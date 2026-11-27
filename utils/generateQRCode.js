import QRCode from 'qrcode';

const options = {
  width: 600,
  margin: 4,
  errorCorrectionLevel: 'M',
  color: { dark: '#000000', light: '#FFFFFF' },
};

export const qrMatrix = (verificationURL) =>
  QRCode.create(verificationURL, options).modules;

export const generateQRBuffer = (verificationURL, width = options.width) =>
  QRCode.toBuffer(verificationURL, { ...options, width, type: 'png' });
export const generateQRSVG = (verificationURL, width = options.width) =>
  QRCode.toString(verificationURL, { ...options, width, type: 'svg' });
export const generateQRDataURL = (verificationURL, width = options.width) =>
  QRCode.toDataURL(verificationURL, { ...options, width, type: 'image/png' });
