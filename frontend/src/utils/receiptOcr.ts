/**
 * Reads the text off a photo of a receipt, in the browser: the photo goes nowhere for this. The engine and the
 * Dutch language data (about 6 MB together) are served by the app (scripts/copy-ocr.mjs) and fetched on first use.
 */
export async function readReceiptText(photo: Blob): Promise<string> {
  const { createWorker, OEM, PSM } = await import("tesseract.js");
  const base = new URL("/ocr", window.location.origin).href;
  const worker = await createWorker("nld", OEM.LSTM_ONLY, {
    workerPath: `${base}/worker.min.js`,
    corePath: base,
    langPath: base,
    // A worker from a blob: address is not allowed by the app's content security policy.
    workerBlobURL: false,
  });
  try {
    // One block of text of varying sizes: keeps a name and its price on the same line.
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, preserve_interword_spaces: "1" });
    const { data } = await worker.recognize(photo);
    return data.text;
  } finally {
    await worker.terminate();
  }
}
