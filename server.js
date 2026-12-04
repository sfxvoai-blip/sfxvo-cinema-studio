const express = require('express');
const multer = require('multer');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

const uploadDir = path.join(__dirname, 'uploads');
const outDir = path.join(__dirname, 'outputs');
fs.mkdirSync(uploadDir, { recursive: true });
fs.mkdirSync(outDir, { recursive: true });

const upload = multer({
  dest: uploadDir,
  limits: { fileSize: 500 * 1024 * 1024 }
});

app.use(express.static(__dirname));
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'SFXVO-Cinema-7.1.4-Studio-v6.html'));
});

app.get('/health', (req, res) => {
  res.status(200).json({ ok: true, service: 'sfxvo-cinema-render' });
});

app.post('/api/render', upload.single('video'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No video file uploaded' });
  }

  const inputPath = req.file.path;
  const trimStart = Math.max(0, parseFloat(req.body.trimStart || '0') || 0);
  const rawEnd = parseFloat(req.body.trimEnd || '120');
  const trimEnd = Math.min(120, Math.max(trimStart + 0.5, isNaN(rawEnd) ? 120 : rawEnd));
  const duration = Math.min(120, Math.max(0.5, trimEnd - trimStart));
  const resolution = req.body.resolution || 'source';
  const masterPct = Math.min(150, Math.max(0, parseFloat(req.body.master || '85') || 85));
  const audioGain = (masterPct / 100).toFixed(2);

  const outputFilename = `sfxvo-${Date.now()}.mp4`;
  const outputPath = path.join(outDir, outputFilename);

  const args = [
    '-y',
    '-ss', trimStart.toFixed(2),
    '-t', duration.toFixed(2),
    '-i', inputPath
  ];

  if (resolution === '480p') {
    args.push('-vf', 'scale=-2:480');
  } else if (resolution === '720p') {
    args.push('-vf', 'scale=-2:720');
  } else if (resolution === '1080p') {
    args.push('-vf', 'scale=-2:1080');
  } else if (resolution === '2160p') {
    args.push('-vf', 'scale=-2:2160');
  }

  args.push(
    '-c:v', 'libx264',
    '-preset', 'veryfast',
    '-crf', '22',
    '-pix_fmt', 'yuv420p',
    '-af', `volume=${audioGain}`,
    '-c:a', 'aac',
    '-b:a', '192k',
    '-movflags', '+faststart',
    outputPath
  );

  const ff = spawn('ffmpeg', args);
  let stderr = '';

  ff.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });

  ff.on('error', (err) => {
    fs.unlink(inputPath, () => {});
    res.status(500).json({ error: 'FFmpeg failed to start', detail: err.message });
  });

  ff.on('close', (code) => {
    fs.unlink(inputPath, () => {});
    if (code !== 0 || !fs.existsSync(outputPath)) {
      fs.unlink(outputPath, () => {});
      return res.status(500).json({ error: 'FFmpeg render failed', detail: stderr.slice(-400) });
    }

    res.download(outputPath, `sfxvo-${resolution}-mixed.mp4`, () => {
      fs.unlink(outputPath, () => {});
    });
  });
});

app.listen(PORT, () => {
  console.log(`SFXVO Cinema server running on port ${PORT}`);
});
