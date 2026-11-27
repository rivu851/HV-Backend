import PDFDocument from 'pdfkit';
import { setImmediate as yieldToEventLoop } from 'node:timers/promises';
import { qrMatrix } from './generateQRCode.js';

const toPoints = (mm) => (mm * 72) / 25.4;
const paper = {
  width: toPoints(210),
  height: toPoints(297),
  margin: toPoints(8),
};

function drawQR(doc, modules, x, y, size) {
  const quietZone = 4;
  const cell = size / (modules.size + quietZone * 2);
  doc.rect(x, y, size, size).fill('white').fillColor('black');
  for (let row = 0; row < modules.size; row += 1) {
    for (let start = 0; start < modules.size;) {
      if (!modules.get(row, start)) {
        start += 1;
        continue;
      }
      let end = start + 1;
      while (end < modules.size && modules.get(row, end)) end += 1;
      doc.rect(
        x + (quietZone + start) * cell,
        y + (quietZone + row) * cell,
        (end - start) * cell,
        cell,
      );
      start = end;
    }
  }
  doc.fill('black');
}

function drawLabel(doc, label, modules, x, y, width, height) {
  const inset = toPoints(2);
  const size = Math.min(height - inset * 2, width * 0.51);
  doc.lineWidth(0.4).rect(x, y, width, height).stroke('#777777');
  drawQR(doc, modules, x + inset, y + (height - size) / 2, size);
  const left = x + size + inset;
  const textWidth = width - size - inset * 2;
  const lines = [
    'HV Nutrition',
    label.name,
    label.category,
    label.sku,
    [label.weight + ' ' + label.weightUnit, label.flavour]
      .filter(Boolean)
      .join(' / '),
    label.serialNumber,
  ];
  const lineHeight = (height - 2 * inset) / lines.length;
  for (const [index, line] of lines.entries()) {
    const fontSize = index === 5 ? 6 : index < 2 ? 9 : 7;
    doc
      .font(index < 2 ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(fontSize)
      .fillColor('black');
    doc.text(line ?? '', left, y + inset + index * lineHeight, {
      width: textWidth,
      height: lineHeight,
      ellipsis: true,
    });
  }
}

export async function generatePDF(entries, { widthMm, heightMm }, output) {
  const width = toPoints(widthMm);
  const height = toPoints(heightMm);
  const columns = Math.floor((paper.width - 2 * paper.margin) / width);
  const rows = Math.floor((paper.height - 2 * paper.margin) / height);
  const slots = columns * rows;
  const matrices = entries.map(({ verificationURL }) =>
    qrMatrix(verificationURL),
  );
  const doc = new PDFDocument({
    autoFirstPage: false,
    size: 'A4',
    margin: 0,
    info: { Title: 'HV Nutrition QR labels' },
  });
  doc.on('error', (error) => output.destroy(error));
  doc.pipe(output);
  let index = 0;
  try {
    for (const [entryIndex, label] of entries.entries()) {
      for (let copy = 0; copy < label.copies; copy += 1) {
        const slot = index % slots;
        if (slot === 0) {
          if (index) await yieldToEventLoop();
          if (output.destroyed) {
            doc.destroy();
            return;
          }
          doc.addPage();
        }
        const x = paper.margin + (slot % columns) * width;
        const y = paper.margin + Math.floor(slot / columns) * height;
        drawLabel(doc, label, matrices[entryIndex], x, y, width, height);
        index += 1;
      }
    }
    doc.end();
  } catch (error) {
    doc.destroy();
    throw error;
  }
}
