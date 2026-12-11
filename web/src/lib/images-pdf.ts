// Turns photos of a document (say both sides of an Aadhaar card, or a 3-page form) into one PDF,
// one photo per A4 page, without a PDF library: each photo is redrawn as a JPEG no wider than 1600 px
// and embedded as is (PDF's DCTDecode filter reads JPEG bytes directly).

const A4 = { w: 595.28, h: 841.89 }; // points
const MAX_PX = 1600;
const MARGIN = 18;

async function toJpeg(file: File): Promise<{ bytes: Uint8Array; w: number; h: number }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_PX / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser cannot draw images");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not read the photo"))), "image/jpeg", 0.82),
  );
  return { bytes: new Uint8Array(await blob.arrayBuffer()), w, h };
}

export async function imagesToPdf(files: File[]): Promise<Blob> {
  const images = [];
  for (const f of files) images.push(await toJpeg(f));

  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (p: Uint8Array | string) => {
    const b = typeof p === "string" ? enc.encode(p) : p;
    parts.push(b);
    length += b.length;
  };
  const object = (n: number, body: (string | Uint8Array)[]) => {
    offsets[n] = length;
    push(`${n} 0 obj\n`);
    body.forEach(push);
    push("\nendobj\n");
  };

  // Objects: 1 catalog, 2 page tree, then per page: page, image, contents.
  const pageIds = images.map((_, i) => 3 + i * 3);
  push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  object(1, ["<< /Type /Catalog /Pages 2 0 R >>"]);
  object(2, [`<< /Type /Pages /Count ${images.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] >>`]);
  images.forEach((img, i) => {
    const [page, image, contents] = [pageIds[i], pageIds[i] + 1, pageIds[i] + 2];
    const fit = Math.min((A4.w - 2 * MARGIN) / img.w, (A4.h - 2 * MARGIN) / img.h);
    const dw = img.w * fit;
    const dh = img.h * fit;
    const draw = `q ${dw.toFixed(2)} 0 0 ${dh.toFixed(2)} ${((A4.w - dw) / 2).toFixed(2)} ${((A4.h - dh) / 2).toFixed(2)} cm /Im0 Do Q`;
    object(page, [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.w} ${A4.h}] /Resources << /XObject << /Im0 ${image} 0 R >> >> /Contents ${contents} 0 R >>`,
    ]);
    object(image, [
      `<< /Type /XObject /Subtype /Image /Width ${img.w} /Height ${img.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.bytes.length} >>\nstream\n`,
      img.bytes,
      "\nendstream",
    ]);
    object(contents, [`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`]);
  });

  const count = 3 + images.length * 3;
  const xref = length;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let n = 1; n < count; n++) push(`${String(offsets[n]).padStart(10, "0")} 00000 n \n`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts as BlobPart[], { type: "application/pdf" });
}
