import Taro from "@tarojs/taro";
import qrcode from "qrcode-generator";

export function makeQR(url: string) {
  const matrix = qrcode(0, "M");
  matrix.addData(url);
  matrix.make();
  const size = (matrix.getModuleCount() + 8) * 8;
  return { matrix, size, src: matrix.createDataURL(8) };
}

export async function saveQR({ matrix, size, src }: ReturnType<typeof makeQR>) {
  if (process.env.TARO_ENV === "h5") {
    const link = document.createElement("a");
    link.href = src;
    link.download = "family.gif";
    link.click();
    return;
  }
  // Export a PNG with a four-module white border. The authorization code stays off the image.
  const canvasId = "family-qr";
  const ctx = Taro.createCanvasContext(canvasId);
  ctx.setFillStyle("#fff");
  ctx.fillRect(0, 0, size, size);
  ctx.setFillStyle("#000");
  for (let row = 0; row < matrix.getModuleCount(); row++) {
    for (let col = 0; col < matrix.getModuleCount(); col++) {
      if (matrix.isDark(row, col))
        ctx.fillRect((col + 4) * 8, (row + 4) * 8, 8, 8);
    }
  }
  await new Promise<void>((resolve) => ctx.draw(false, resolve));
  const file = await Taro.canvasToTempFilePath({
    canvasId,
    fileType: "png",
    width: size,
    height: size,
    destWidth: size,
    destHeight: size,
  });
  await Taro.saveImageToPhotosAlbum({ filePath: file.tempFilePath });
  Taro.showToast({ title: "已保存到相册" });
}
