# Vendored QR libraries

These files are included so the app can build and scan QR codes fully offline, with no external API.

## jsQR 1.4.0
- File: `jsQR.js` (official `dist/jsQR.js` from the [jsQR](https://github.com/cozmo/jsQR) package)
- Licence: Apache License 2.0 (see `jsQR.LICENSE`)
- Used as the camera QR decoder. `BarcodeDetector` is not available in Safari on iPhone.

## qrcode-generator 1.4.4
- File: `qrcode-generator.js` (official `qrcode.js` from [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator))
- Licence: MIT (see `qrcode-generator.LICENSE`)
- Used only on `setup-qr.html` to draw the setup QR in the browser.

## Fluent Emoji
- Inline form icons in index.html use Microsoft Fluent Emoji (https://github.com/microsoft/fluentui-emoji), with some additional custom drawings.
- Licence: MIT (see fluent-emoji.LICENSE).
