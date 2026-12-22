const express = require('express');
const multer = require('multer');
const ganache = require('ganache');
const { ethers } = require('ethers');
const solc = require('solc');
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

// Application settings. Defaults keep the prototype on this computer.
const PORT = Number(process.env.PORT || 3000);
const BASE_URL = (process.env.BASE_URL || 'http://localhost:' + PORT).replace(/\/$/, '');
const DATA = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const PDFS = path.join(DATA, 'pdfs');
const CATEGORIES = [
  'Workshop',
  'Internship',
  'Competition',
  'Course',
  'Academic Achievement',
  'Seminar',
  'Other',
];
// PDFs, issuer credentials and local chain data stay outside the public folder.
fs.mkdirSync(PDFS, { recursive: true });
// Generate the demo issuer PIN once, then reuse it on subsequent starts.
const pinPath = path.join(DATA, 'issuer-pin.txt');
if (!fs.existsSync(pinPath))
  fs.writeFileSync(pinPath, crypto.randomBytes(9).toString('hex'), { mode: 0o600 });
const PIN = process.env.ISSUER_PIN || fs.readFileSync(pinPath, 'utf8').trim();
// SHA-256 creates a fixed-length fingerprint from the exact PDF bytes.
const sha = (bytes) => '0x' + crypto.createHash('sha256').update(bytes).digest('hex');
const dbPath = path.join(DATA, 'records.json');
const records = fs.existsSync(dbPath) ? JSON.parse(fs.readFileSync(dbPath, 'utf8')) : [];
// Save metadata via a temporary file so readers do not see a half-written JSON file.
function save() {
  fs.writeFileSync(dbPath + '.tmp', JSON.stringify(records, null, 2));
  fs.renameSync(dbPath + '.tmp', dbPath);
}
// Certificate IDs are UUIDs; reject malformed IDs before accessing storage.
const validId = (id) =>
  typeof id === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
// Only the issuer can issue, download or revoke certificates. Compare PIN hashes in constant time.
const authorized = (req, res, next) => {
  if (
    !crypto.timingSafeEqual(
      Buffer.from(sha(req.get('x-issuer-pin') || '')),
      Buffer.from(sha(PIN)),
    )
  )
    return res.status(401).json({ error: 'Invalid issuer PIN.' });
  next();
};
const fail = (res, message, status = 400) => res.status(status).json({ error: message });
// Clean and validate form values before using them in the PDF.
function clean(body, key, max) {
  const s = typeof body[key] === 'string' ? body[key].trim().replace(/\s+/g, ' ') : '';
  if (!s || s.length > max || /[\x00-\x1f]/.test(s))
    throw new Error(key + ' must contain 1–' + max + ' characters.');
  // The bundled PDF font supports Latin characters; avoid silently corrupting names.
  if (/[^\x20-\x7E\xA0-\xFF]/.test(s))
    throw new Error(key + ' must use Latin characters in this prototype.');
  return s;
}
// Every certificate uses the same required fields, even for different achievement types.
function validate(body) {
  const d = {
    name: clean(body, 'name', 70),
    studentId: clean(body, 'studentId', 40),
    institution: clean(body, 'institution', 80),
    category: clean(body, 'category', 35),
    title: clean(body, 'title', 100),
    date: clean(body, 'date', 10),
  };
  if (!CATEGORIES.includes(d.category))
    throw new Error('Choose a valid certificate category.');
  const parsed = new Date(d.date + 'T00:00:00Z');
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(d.date) ||
    isNaN(parsed) ||
    parsed.toISOString().slice(0, 10) !== d.date
  )
    throw new Error('Enter a valid achievement date.');
  return d;
}
// Create the final PDF in memory. The QR code points to the ID lookup, not a proof of authenticity.
async function makePDF(d, id) {
  const qr = await QRCode.toBuffer(BASE_URL + '/?verify=' + id, {
    width: 220,
    margin: 2,
    errorCorrectionLevel: 'M',
  });
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      layout: 'landscape',
      margin: 0,
      info: { Title: 'CertiChain Certificate ' + id, Author: d.institution },
    });
    const parts = [];
    doc.on('data', (p) => parts.push(p));
    doc.on('end', () => resolve(Buffer.concat(parts)));
    doc.on('error', reject);
    // Draw the standardized A4 landscape certificate, keeping its layout unchanged.
    const w = doc.page.width,
      h = doc.page.height;
    doc.rect(0, 0, w, h).fill('#f7f5ed');
    doc
      .lineWidth(2)
      .rect(23, 23, w - 46, h - 46)
      .stroke('#1b3d37');
    doc
      .lineWidth(0.7)
      .rect(31, 31, w - 62, h - 62)
      .stroke('#b69a58');
    doc
      .fillColor('#1b3d37')
      .font('Helvetica-Bold')
      .fontSize(14)
      .text('CERTICHAIN', 0, 59, { width: w, align: 'center' });
    doc
      .fillColor('#7b6843')
      .font('Helvetica')
      .fontSize(12)
      .text('STANDARDIZED DIGITAL CREDENTIAL', 0, 88, {
        width: w,
        align: 'center',
        characterSpacing: 2,
      });
    doc
      .fillColor('#1b3d37')
      .font('Times-Bold')
      .fontSize(37)
      .text('Certificate of Achievement', 65, 121, { width: w - 130, align: 'center' });
    doc
      .font('Helvetica')
      .fontSize(13)
      .fillColor('#52665c')
      .text('This certifies that', 65, 183, { width: w - 130, align: 'center' });
    // Reduce the name font size if necessary to fit the available space.
    doc.fillColor('#1b3d37').font('Times-Bold').fontSize(34);
    doc
      .fontSize(Math.min(34, (34 * (w - 135)) / doc.widthOfString(d.name)))
      .text(d.name, 65, 210, { width: w - 130, align: 'center' });
    doc
      .font('Helvetica')
      .fontSize(11)
      .fillColor('#52665c')
      .text('Student ID: ' + d.studentId, 65, 263, { width: w - 130, align: 'center' });
    doc
      .fontSize(13)
      .text('has been awarded the following credential', 65, 290, {
        width: w - 130,
        align: 'center',
      });
    doc
      .fillColor('#1b3d37')
      .font('Helvetica-Bold')
      .fontSize(d.title.length > 55 ? 18 : 22)
      .text(d.title, 90, 318, { width: w - 180, align: 'center' });
    doc
      .font('Helvetica')
      .fontSize(13)
      .fillColor('#52665c')
      .text(d.category + '  |  ' + d.date, 65, 373, { width: w - 130, align: 'center' });
    doc
      .moveTo(65, 424)
      .lineTo(w - 65, 424)
      .stroke('#b69a58');
    doc
      .fillColor('#1b3d37')
      .font('Helvetica-Bold')
      .fontSize(10)
      .text('ISSUING ORGANIZATION', 65, 442);
    doc.font('Helvetica').fontSize(13).text(d.institution, 65, 459, { width: 400 });
    doc
      .fontSize(9)
      .fillColor('#52665c')
      .text('Certificate ID: ' + id, 65, 503, { width: 500 });
    doc.text('Verify the original PDF against its blockchain fingerprint.', 65, 518, {
      width: 500,
    });
    doc.image(qr, w - 156, 437, { width: 82 });
    doc
      .fontSize(8)
      .text('Scan to look up record', w - 178, 525, { width: 125, align: 'center' });
    doc.end();
  });
}
// Start the local blockchain, prepare the registry, then expose the HTTP API.
async function main() {
  // The chain database persists locally. Ganache's deterministic wallet is for demos only.
  const chain = ganache.provider({
    logging: { quiet: true },
    database: { dbPath: path.join(DATA, 'chain') },
    chain: { chainId: 1337, hardfork: 'shanghai' },
    wallet: { deterministic: true },
  });
  const provider = new ethers.BrowserProvider(chain);
  const signer = await provider.getSigner();
  // Compile the Solidity source into an ABI (the contract interface) and deployable bytecode.
  const source = fs.readFileSync(
    path.join(__dirname, 'contracts', 'CertificateRegistry.sol'),
    'utf8',
  );
  const output = JSON.parse(
    solc.compile(
      JSON.stringify({
        language: 'Solidity',
        sources: { 'CertificateRegistry.sol': { content: source } },
        settings: {
          evmVersion: 'shanghai',
          outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } },
        },
      }),
    ),
  );
  const errors = (output.errors || []).filter((e) => e.severity === 'error');
  if (errors.length) throw new Error(errors.map((e) => e.formattedMessage).join('\n'));
  const artifact = output.contracts['CertificateRegistry.sol'].CertificateRegistry;
  const contractFile = path.join(DATA, 'contract.json');
  let registry;
  // Reconnect to the existing registry after a restart; deploy only on the first run.
  if (fs.existsSync(contractFile)) {
    const { address } = JSON.parse(fs.readFileSync(contractFile, 'utf8'));
    if ((await provider.getCode(address)) === '0x')
      throw new Error('Stored registry missing. Restore the local chain data.');
    registry = new ethers.Contract(address, artifact.abi, signer);
  } else {
    registry = await new ethers.ContractFactory(
      artifact.abi,
      artifact.evm.bytecode.object,
      signer,
    ).deploy();
    await registry.waitForDeployment();
    fs.writeFileSync(
      contractFile,
      JSON.stringify({ address: await registry.getAddress() }, null, 2),
    );
  }
  const address = await registry.getAddress();
  const issuer = await registry.issuer();
  const app = express();
  app.disable('x-powered-by');
  // Serve the website with basic browser security headers and bounded request sizes.
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy':
        "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'",
    });
    next();
  });
  app.use(express.json({ limit: '32kb' }));
  app.use(express.static(path.join(__dirname, 'public')));
  // Keep verification uploads in memory and limit their size to 8 MB.
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 2 },
  });
  // Read the authoritative certificate hash and revocation flag directly from the contract.
  const readRecord = async (id) => {
    const [hash, ts, revoked] = await registry.get(id);
    return Number(ts) === 0
      ? null
      : {
          id,
          hash,
          issuedAt: new Date(Number(ts) * 1000).toISOString(),
          revoked,
          issuer,
          contract: address,
        };
  };
  // Public network status is displayed in the website's registry panel.
  app.get('/api/network', async (req, res) =>
    res.json({
      chainId: 1337,
      network: 'Local Ethereum / Ganache',
      contract: address,
      issuer,
      block: await provider.getBlockNumber(),
    }),
  );
  // Combine private local metadata with current on-chain status for the issuer dashboard.
  app.get('/api/issuer/records', authorized, async (req, res) => {
    const list = await Promise.all(
      records.map(async (r) => ({
        ...r,
        revoked: (await readRecord(r.id))?.revoked ?? false,
      })),
    );
    res.json(list.reverse());
  });
  // Serialize writes to avoid concurrent requests issuing duplicate active credentials.
  let queue = Promise.resolve();
  function serialized(fn) {
    const result = queue.then(fn);
    queue = result.catch(() => {});
    return result;
  }
  // Issue a certificate: validate, prevent duplicates, create the PDF, and register its hash.
  app.post('/api/issuer/issue', authorized, async (req, res) => {
    let d;
    try {
      d = validate(req.body || {});
    } catch (e) {
      return fail(res, e.message);
    }
    return serialized(async () => {
      // The duplicate key identifies the same student and achievement within this local app.
      const key = [d.studentId, d.institution, d.category, d.title, d.date]
        .map((x) => x.toLowerCase())
        .join('|');
      for (const previous of records.filter((r) => r.key === key)) {
        const state = await readRecord(previous.id);
        if (state && !state.revoked)
          return fail(
            res,
            'An active certificate already exists for this student and achievement.',
            409,
          );
      }
      // Hash the final PDF bytes only after the certificate and QR code have been generated.
      const id = crypto.randomUUID(),
        bytes = await makePDF(d, id),
        hash = sha(bytes);
      fs.writeFileSync(path.join(PDFS, id + '.pdf'), bytes);
      // Wait for the blockchain transaction to be mined before reporting success.
      const receipt = await (await registry.issue(id, hash)).wait();
      const record = {
        ...d,
        id,
        key,
        hash,
        tx: receipt.hash,
        block: receipt.blockNumber,
        issuedAt: new Date().toISOString(),
      };
      records.push(record);
      save();
      res.status(201).json(record);
    });
  });
  // PDF downloads require issuer access; original files are not served publicly.
  app.get('/api/issuer/pdf/:id', authorized, (req, res) => {
    if (!validId(req.params.id)) return fail(res, 'Invalid certificate ID.');
    const file = path.join(PDFS, req.params.id + '.pdf');
    if (!fs.existsSync(file)) return fail(res, 'PDF not found.', 404);
    res.download(file, 'CertiChain-' + req.params.id + '.pdf');
  });
  // Revocation marks a credential inactive without deleting the historical record.
  app.post('/api/issuer/revoke/:id', authorized, async (req, res) => {
    const id = req.params.id;
    if (!validId(id)) return fail(res, 'Invalid certificate ID.');
    return serialized(async () => {
      const r = await readRecord(id);
      if (!r) return fail(res, 'Certificate not found.', 404);
      if (r.revoked) return fail(res, 'Certificate already revoked.', 409);
      const receipt = await (await registry.revoke(id)).wait();
      res.json({ id, revoked: true, tx: receipt.hash });
    });
  });
  // An ID or QR lookup checks whether a record exists; it does not verify the uploaded document.
  app.get('/api/certificate/:id', async (req, res) => {
    const id = req.params.id;
    if (!validId(id)) return fail(res, 'Enter a valid certificate ID.');
    const r = await readRecord(id);
    if (!r) return fail(res, 'No blockchain record found.', 404);
    res.json(r);
  });
  // Verify integrity by hashing the uploaded file and comparing it with the stored hash.
  app.post('/api/verify', upload.single('pdf'), async (req, res) => {
    const id = req.body.id;
    if (!validId(id)) return fail(res, 'Enter a valid certificate ID.');
    if (!req.file || req.file.buffer.subarray(0, 5).toString() !== '%PDF-')
      return fail(res, 'Upload an original PDF (maximum 8 MB).');
    const r = await readRecord(id);
    if (!r) return fail(res, 'No blockchain record found.', 404);
    // A matching file is still invalid if its credential has been revoked.
    const uploadedHash = sha(req.file.buffer),
      match = uploadedHash === r.hash;
    res.json({
      ...r,
      uploadedHash,
      match,
      status: r.revoked ? 'revoked' : match ? 'authentic' : 'mismatch',
    });
  });
  // Return readable error messages without exposing internal error details to the browser.
  app.use((err, req, res, next) => {
    console.error(err.message);
    if (err instanceof multer.MulterError)
      return fail(res, 'Upload rejected. Use one PDF up to 8 MB.');
    if (err.status === 400) return fail(res, 'Invalid request.');
    fail(res, 'Server error. Check the terminal.', 500);
  });
  // Bind to localhost by default so the demo issuer is not exposed on the network.
  const host = process.env.HOST || '127.0.0.1';
  app.listen(PORT, host, () => {
    console.log(
      '\nCertiChain running at ' +
        BASE_URL +
        '\nIssuer PIN: ' +
        PIN +
        '\nRegistry: ' +
        address +
        '\nKeep this terminal open.\n',
    );
  });
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
