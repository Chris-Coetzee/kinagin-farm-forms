// Kinagin Farm Forms – reusable QR scanner (camera + jsQR).
// Used to read the phone-setup code, and later to read bin QR codes.
// Decode is local; nothing is sent to a server.
(function (global) {
  'use strict';

  function parseSetupLink(text) {
    if (!text || typeof text !== 'string') return null;
    text = text.trim();
    var hash = '';
    var hashAt = text.indexOf('#');
    if (hashAt >= 0) hash = text.slice(hashAt + 1);
    else if (/^setup\?/i.test(text)) hash = text;
    else return null;
    if (!/^setup(\?|$)/i.test(hash)) return null;
    var query = '';
    var qAt = hash.indexOf('?');
    if (qAt >= 0) query = hash.slice(qAt + 1);
    var params;
    try { params = new URLSearchParams(query); } catch (e) { return null; }
    var key = String(params.get('key') || '').trim();
    if (!key) return null;
    var url = String(params.get('url') || '').trim();
    return { key: key, url: url };
  }

  function decodeQrImageData(imageData, options) {
    if (typeof jsQR !== 'function') throw new Error('jsQR is missing');
    if (!imageData || !imageData.data || !imageData.width || !imageData.height) return null;
    var code = jsQR(imageData.data, imageData.width, imageData.height, options || {
      inversionAttempts: 'attemptBoth'
    });
    return (code && code.data) ? String(code.data) : null;
  }

  function stopStream(stream) {
    if (!stream) return;
    var tracks = stream.getTracks ? stream.getTracks() : [];
    for (var i = 0; i < tracks.length; i++) {
      try { tracks[i].stop(); } catch (e) {}
    }
  }

  // startQrScanner({ video, onCode, onError, facingMode, autoStop })
  // onCode(text) may return false to keep scanning (e.g. the frame was not a setup code).
  // Returns a handle { stop: function } (also available after the camera starts).
  function startQrScanner(opts) {
    opts = opts || {};
    var video = opts.video;
    if (!video) throw new Error('startQrScanner needs a video element');
    var onCode = opts.onCode || function () {};
    var onError = opts.onError || function () {};
    var facingMode = opts.facingMode || { ideal: 'environment' };
    var autoStop = opts.autoStop !== false;
    var stopped = false;
    var raf = 0;
    var stream = null;
    var canvas = document.createElement('canvas');
    var ctx = canvas.getContext('2d', { willReadFrequently: true });

    function handle() {
      return { stop: stop };
    }

    function stop() {
      stopped = true;
      if (raf) {
        try { cancelAnimationFrame(raf); } catch (e) {}
        raf = 0;
      }
      stopStream(stream);
      stream = null;
      try {
        video.pause();
        video.srcObject = null;
      } catch (e) {}
    }

    function tick() {
      if (stopped) return;
      if (video.readyState >= 2 && video.videoWidth && video.videoHeight) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        try {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          var imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          var text = decodeQrImageData(imageData);
          if (text) {
            var keepGoing = false;
            try { keepGoing = onCode(text) === false; } catch (e) { onError(e); }
            if (!keepGoing) {
              if (autoStop) stop();
              return;
            }
          }
        } catch (e) {
          // A transient draw error should not stop the loop.
        }
      }
      raf = requestAnimationFrame(tick);
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      var err = new Error('This phone cannot open the camera in the app.');
      onError(err);
      return Promise.reject(err);
    }

    var start = navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: facingMode,
        width: { ideal: 1280 },
        height: { ideal: 720 }
      }
    }).then(function (mediaStream) {
      if (stopped) {
        stopStream(mediaStream);
        return handle();
      }
      stream = mediaStream;
      video.setAttribute('playsinline', 'true');
      video.setAttribute('webkit-playsinline', 'true');
      video.muted = true;
      video.autoplay = true;
      video.srcObject = stream;
      var played = video.play();
      if (played && typeof played.then === 'function') {
        return played.then(function () {
          raf = requestAnimationFrame(tick);
          return handle();
        }).catch(function () {
          // play() can reject if the overlay is not visible yet; still tick
          raf = requestAnimationFrame(tick);
          return handle();
        });
      }
      raf = requestAnimationFrame(tick);
      return handle();
    }).catch(function (err) {
      onError(err);
      throw err;
    });

    start.stop = function () { stop(); };
    return start;
  }

  global.KinaginQr = {
    parseSetupLink: parseSetupLink,
    decodeQrImageData: decodeQrImageData,
    startQrScanner: startQrScanner
  };
})(typeof window !== 'undefined' ? window : this);
