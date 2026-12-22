# CertiChain

A blockchain-based academic certificate standardization and verification system. CertiChain lets an authorized demo issuer create consistent PDF credentials, register their exact SHA-256 fingerprints on an Ethereum smart contract and verify uploaded documents against those records.
## 📸 Project Showcase

### Homepage

![Homepage](Screenshots/HomePage.png)

### Issuer Dashboard

![Issuer Dashboard](Screenshots/IsuuerDashboard.png)

### Certificate Generation

![Certificate Generation](Screenshots/Cert%20Genration.png)

### Certificate Verification

![Verification](Screenshots/Verification.png)

## Quick start (Windows, macOS or Linux)

1. Install Node.js 22 LTS (Node 20+ supported): https://nodejs.org/
2. Extract the project ZIP, then open the CertiChain folder in VS Code.
3. Open Terminal > New Terminal. Run:

```bash
npm install
npm start
```

On Windows PowerShell, if script execution is blocked, use `npm.cmd install` and `npm.cmd start` instead.

4. Open http://localhost:3000 in your browser. Copy the **Issuer PIN** printed in the terminal.
5. Open **Issuer dashboard**, enter the PIN and issue a certificate with fictional student details.
6. Download the generated PDF and copy its certificate ID.
7. Open **Verify certificate**, paste the ID, upload the PDF, and click **Verify PDF**.

Keep the terminal open while using the website. Stop it with Ctrl+C. Run `npm start` again to reuse the saved registry and records.

If the terminal says npm is not recognized, install Node.js and restart VS Code. If PowerShell prevents npm.ps1 from running, change the VS Code terminal profile to Command Prompt and retry.

## Features

- Standardized PDF with student name, roll number, organization, credential category, title, achievement date, UUID and QR code.
- Local issuer access using a random PIN printed at startup.
- Real Solidity smart contract compiled and deployed automatically into a persistent local Ganache Ethereum blockchain.
- SHA-256 hash calculated from the **final PDF bytes** and saved on-chain.
- Public record lookup by certificate ID, separate from full PDF verification.
- Exact-file comparison, missing record detection, revocation and duplicate active issuance prevention.
- Issuance transaction hash, block number, registry address and issuer wallet displayed.
- Off-chain PDFs and private student data kept in the ignored `data/` directory.

## Architecture

```mermaid
flowchart TD
  A[Issuer dashboard] --> B[Node.js / Express API]
  B --> C[PDFKit + QR code]
  C --> D[SHA-256 hash of final PDF]
  D --> E[Solidity certificate registry]
  E --> F[Persistent local Ganache Ethereum]
  C --> G[Private local PDF storage]
  H[Verifier uploads ID + PDF] --> B
  B --> E
  B --> I[Authentic / mismatch / revoked / not found]
```

| Layer | Technology |
|---|---|
| Web UI | HTML, CSS, vanilla JavaScript |
| Server | Node.js, Express |
| Certificate | PDFKit, QRCode |
| Cryptography | Node crypto SHA-256 |
| Smart contract | Solidity, solc, ethers.js |
| Local blockchain | Ganache |

## Demo script

1. Use a fictional student, fictional roll number and fictional institution.
2. Issue a workshop certificate. Show its blockchain transaction hash, SHA-256 and unique ID.
3. Download the PDF, then verify the original PDF: **Authentic PDF**.
4. In a PDF editor, change a field or use print-to-PDF to make a different valid PDF. Upload the changed copy using the same ID: **PDF does not match**. Even harmless re-exporting changes the hash.
5. Look up the ID without a file: **Blockchain record found**, not full verification.
6. Revoke the certificate from the issuer dashboard and verify the original again: **Certificate revoked**.

## Tests

```bash
npm test
```

The integration test uses a temporary local chain and tests PIN protection, issuance, hashes, tampering, duplicate detection, unknown records, revocation, reissuance and restart persistence. It does not change your normal project data.

## Reading the source code

Start with `public/index.html` to see the two screens, then `public/app.js` for the browser interactions. In `server.js`, read the validation and PDF generation functions, followed by the blockchain setup and API routes. Finally, read `contracts/CertificateRegistry.sol` to understand the three core contract functions: issue, revoke and get. Comments throughout the source explain the important decisions.

## Smart contract

`contracts/CertificateRegistry.sol` defines the registry. Only the deployer wallet can issue and revoke. Each UUID maps to its document hash, issuance timestamp and revoked status. The smart contract never receives names, roll numbers or PDF contents. The blockchain is local: anyone who controls the server and chain storage can replace the entire network. It is not a decentralized trust infrastructure.

## Configuration

Optional environment variables: `PORT` (3000), `HOST` (127.0.0.1), `BASE_URL` (http://localhost:3000), `DATA_DIR` (data), `ISSUER_PIN` (random generated PIN by default). Maintain local-only access for the prototype.

QR codes point to `BASE_URL`; localhost QR links work on the computer hosting the application, not on other people's phones. Public scanning requires a correctly configured, secured, hosted verifier and matching URL before issue. The QR code is a lookup shortcut, not proof of authenticity.

## Limitations & roadmap

This is a learning prototype, not an accredited credential platform or a production security system.

- Issuer authorization is a single local demo PIN plus a local deployer wallet. The institution name is entered by the issuer, not independently verified.
- The blockchain is a real local EVM chain, not a public/testnet deployment or distributed trust network. The built-in Ganache deterministic wallet is publicly known and must never be used with real funds or public deployments.
- A SHA-256 match confirms exact PDF bytes, not that a student actually earned the achievement. A copied genuine PDF can still match; validate identity separately.
- Files edited, re-exported or regenerated will not match even if visually identical. Keep the original.
- The template uses Latin characters. An embedded multilingual font and further accessibility work are future improvements.
- Duplicate detection is based on private local metadata, not on-chain identity. PDFs and metadata are stored locally; avoid actual student data and never commit the data folder.
- Production requires verified institutional onboarding, multiple wallet roles, secure key storage, authenticated backend, rate limiting, privacy controls, HTTPS, reliable storage with backups, an independent chain and professional security review.
- Consider adding standard data schemas such as W3C Verifiable Credentials, issuer digital signatures, institution dashboards and student-controlled sharing.

## Folder structure

```
CertiChain/
  contracts/CertificateRegistry.sol
  public/index.html
  public/style.css
  public/app.js
  test/integration.test.js
  server.js
  package.json
  package-lock.json
  .gitignore
  README.md
```

## Put it on GitHub

Create an empty public repository (if you have permission to share the project) named `certichain`. Do not initialize it with another README. From the local project terminal:

```bash
git init
git add .
git commit -m "Rebuild CertiChain academic credential verification prototype"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/certichain.git
git push -u origin main
```

Replace YOUR-USERNAME. If needed, install Git from https://git-scm.com/. After pushing, make sure `data/` and `node_modules/` are absent. Add screenshots of fictional certificates and a demo video to the repository and LinkedIn post.

Portfolio wording: "Rebuilt and improved my third-year academic project as a local Ethereum-based certificate issuance and verification prototype." Do not describe it as a live decentralized or accredited system.
