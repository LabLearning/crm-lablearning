import { PDFArray, PDFDict, PDFDocument, PDFDropdown, PDFName, PDFNumber, PDFRef, PDFStream, StandardFonts, rgb } from 'pdf-lib'

/**
 * Fige l'imprimé : les valeurs deviennent du contenu de page, plus aucun
 * champ ne se modifie. Le gabarit AGEFICE a des widgets sans page (/P)
 * exacte : flatten() les supprime mais leur référence reste dans les
 * /Annots de la page 1, ce que les lecteurs signalent comme un fichier
 * abîmé. On retire ces références mortes.
 */
export async function figerFormulairePec(doc: PDFDocument) {
  const form = doc.getForm()
  // Une liste restée sur son invite (« Sélectionner l'option… ») s'imprimerait telle quelle : on la vide
  for (const champ of form.getFields()) {
    if (!(champ instanceof PDFDropdown)) continue
    const choisi = champ.getSelected()[0]
    if (!choisi || /^s[ée]lectionner/i.test(choisi)) champ.clear()
  }
  form.updateFieldAppearances(await doc.embedFont(StandardFonts.Helvetica))
  // Les cases du gabarit sont dessinées sur 18 pt pour un emplacement de 12,8 pt :
  // un lecteur les met à l'échelle, flatten() les pose telles quelles et elles
  // mangent la première lettre du libellé. On cale chaque dessin sur son emplacement.
  for (const champ of form.getFields()) {
    for (const widget of champ.acroField.getWidgets()) {
      const rect = widget.getRectangle()
      const normal = widget.dict.lookupMaybe(PDFName.of('AP'), PDFDict)?.lookup(PDFName.of('N'))
      const flux = normal instanceof PDFDict && !(normal instanceof PDFStream)
        ? normal.values().map((v) => doc.context.lookup(v)).filter((v): v is PDFStream => v instanceof PDFStream)
        : normal instanceof PDFStream ? [normal] : []
      for (const f of flux) {
        const bbox = f.dict.lookupMaybe(PDFName.of('BBox'), PDFArray)
        if (!bbox || bbox.size() !== 4) continue
        const [x0, y0, x1, y1] = [0, 1, 2, 3].map((i) => (bbox.lookup(i, PDFNumber)).asNumber())
        const l = x1 - x0, h = y1 - y0
        if (l <= 0 || h <= 0 || (Math.abs(l - rect.width) < 0.5 && Math.abs(h - rect.height) < 0.5)) continue
        const sx = rect.width / l, sy = rect.height / h
        f.dict.set(PDFName.of('Matrix'), doc.context.obj([sx, 0, 0, sy, -x0 * sx, -y0 * sy]))
      }
    }
  }
  form.flatten({ updateFieldAppearances: false })
  for (const page of doc.getPages()) {
    const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray)
    if (!annots) continue
    // Retrait sur place : le tableau peut être un objet indirect partagé
    for (let i = annots.size() - 1; i >= 0; i--) {
      const a = annots.get(i)
      if (a instanceof PDFRef && doc.context.lookup(a) === undefined) annots.remove(i)
    }
    if (annots.size() === 0) page.node.delete(PDFName.of('Annots'))
  }
}

/**
 * Page 3 de l'imprimé : cadre « Nom prénom et signature du demandeur » à
 * gauche, cadre du représentant de l'organisme à droite (exigé en cas de
 * mandat ; la liste des pièces AGEFICE demande l'imprimé signé par les deux).
 * Coordonnées mesurées sur le gabarit 2025/2026 (A4, 595 x 842 pt).
 */
export async function apposerSignaturesPec(doc: PDFDocument, s: {
  signature: string; signataire: string; horodatage: string
  representant: string; qualite: string; organisme: string; tampon: string | null
}) {
  const page = doc.getPages()[2]
  if (!page) return
  const police = await doc.embedFont(StandardFonts.Helvetica)
  const gras = await doc.embedFont(StandardFonts.HelveticaBold)
  const encre = rgb(0.11, 0.1, 0.09)
  const gris = rgb(0.4, 0.4, 0.4)
  // Les polices standard ne savent écrire que le jeu WinAnsi
  const sur = (t: string) => t.replace(/[\u202f\u00a0]/g, ' ').replace(/[^\x20-\x7e\u00a0-\u00ff\u0152\u0153\u2019\u20ac]/g, '')

  const image = async (source: string) => {
    try {
      if (source.startsWith('data:image/png')) return await doc.embedPng(Buffer.from(source.split(',')[1], 'base64'))
      if (source.startsWith('data:image/jp')) return await doc.embedJpg(Buffer.from(source.split(',')[1], 'base64'))
      const r = await fetch(source)
      if (!r.ok) return null
      const octets = new Uint8Array(await r.arrayBuffer())
      return /\.jpe?g($|\?)/i.test(source) ? await doc.embedJpg(octets) : await doc.embedPng(octets)
    } catch { return null }
  }
  const dansCadre = (img: any, x: number, y: number, l: number, h: number) => {
    const ratio = Math.min(l / img.width, h / img.height)
    const lw = img.width * ratio, hh = img.height * ratio
    page.drawImage(img, { x: x + (l - lw) / 2, y: y + (h - hh) / 2, width: lw, height: hh })
  }

  // Demandeur
  page.drawText(sur(s.signataire), { x: 92, y: 210, size: 9, font: gras, color: encre })
  const sig = await image(s.signature)
  if (sig) dansCadre(sig, 92, 128, 180, 74)
  page.drawText(sur(s.horodatage), { x: 92, y: 120, size: 6.5, font: police, color: gris })

  // Organisme de formation
  const ident = [s.representant, s.qualite].filter(Boolean).join(', ')
  if (ident) page.drawText(sur(ident), { x: 335, y: 186, size: 8.5, font: gras, color: encre })
  if (s.organisme) page.drawText(sur(s.organisme), { x: 335, y: 175, size: 8, font: police, color: encre })
  const tampon = s.tampon ? await image(s.tampon) : null
  if (tampon) dansCadre(tampon, 335, 112, 170, 60)
}
