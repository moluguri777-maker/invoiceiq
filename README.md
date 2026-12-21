# The Invoice That Almost Got Paid — InvoiceIQ

**Author:** Moluguri Pranitha  
**Project:** AI-powered invoice extraction, validation and duplicate detection

[GitHub Repository](https://github.com/moluguri777-maker/invoiceiq)

## The problem, in my words

A city council processes hundreds of supplier invoices every week. Manually entering invoice information creates opportunities for transcription errors, incorrect totals and duplicate payments.

I built **InvoiceIQ**, a web application that uses AI to extract structured information from invoice documents and combines it with deterministic validation rules and duplicate detection.

The goal is not to let AI approve payments automatically. Instead, it helps accounts staff identify what looks correct, what needs attention and what should be reviewed by a human before approval.

## Questions I asked (and the answers), and questions I'd still ask

The following are questions I would clarify with the council before introducing this system into its actual payment workflow. Since these questions have not yet been answered by the council, the prototype uses the assumptions listed below.

| Question for the council | Assumption made for this prototype |
|---|---|
| Which invoice formats are received? | PDF, JPG, JPEG and PNG are supported. |
| Which currencies are used? | Currency is extracted and normalized, but foreign-exchange conversion is outside the current scope. |
| What makes an invoice a duplicate? | Exact file matches, normalized invoice-number matches and vendor/amount/date similarities are considered. |
| Can an AI system approve payments independently? | No. Human review and explicit approval are required. |
| Who can upload, review and approve invoices? | Role-based access is implemented for Admin, Clerk and Approver. |
| How long must invoice documents be retained? | Retention and deletion policies need to be defined by the council. |
| Which accounting or payment system must be integrated? | This prototype operates independently and does not initiate payments. |

**Additional questions I'd ask:**

- Are there specific tax rules or invoice formats mandated by the council?
- Should duplicate detection consider invoices from different branches of the same supplier?
- What audit and document-retention requirements apply?
- Should the system integrate with the council's existing accounting software?

## Assumptions I made

1. AI extraction is an initial interpretation, not a source of unquestionable truth.
2. Financial calculations and validation use deterministic backend logic rather than relying on an AI-generated judgement.
3. Missing or uncertain information should be surfaced for human review instead of silently filled with guessed values.
4. Duplicate detection should use multiple signals to reduce the possibility of repeated payments.
5. Approval and rejection decisions should be recorded in an audit trail.
6. User access should be restricted according to assigned roles.
7. The prototype uses synthetic test invoices rather than real supplier documents.

## What I built and how to run it

### Features

- **Invoice upload:** Accepts PDF, JPG, JPEG and PNG files.
- **AI extraction:** Uses Google Gemini to extract vendor information, invoice number, dates, line items, taxes and totals into structured data.
- **Financial validation:** Performs 10 deterministic checks, including required fields, date consistency and arithmetic reconciliation.
- **Duplicate detection:** Uses SHA-256 file hashes, normalized vendor and invoice numbers, similarity checks and vendor/amount/date comparisons.
- **Human review:** Allows users to inspect extracted information, edit invoice details and line items, and record review decisions.
- **Approval controls:** Prevents approval when critical validation issues or unresolved duplicate conflicts remain.
- **Role-based access control:** Supports Admin, Clerk and Approver roles.
- **Audit logs:** Records important invoice processing and review actions.

### Technology stack

| Layer | Technologies |
|---|---|
| Frontend | React, Vite, JavaScript, Tailwind CSS |
| Backend | Node.js, Express.js |
| Database | MySQL, mysql2 |
| AI | Google Gemini API, @google/genai |
| Authentication | Express Session, bcryptjs |
| Document processing | Multer, pdf-parse, pdfjs-dist |
| HTTP communication | Axios |

### Architecture

1. The user uploads an invoice through the React frontend.
2. Express validates the file and stores it in the upload directory.
3. The backend extracts document content and sends it to Gemini for structured extraction.
4. Extracted data is processed by deterministic validation and duplicate-detection logic.
5. Invoice details, validation results and audit events are stored in MySQL.
6. The user reviews the results and takes the appropriate action.

### Run locally

**Prerequisites**

- Node.js 22
- MySQL Server
- Google Gemini API key
- Git

**1. Clone the repository**

```bash
git clone https://github.com/moluguri777-maker/invoiceiq.git
cd invoiceiq
```

**2. Install dependencies**

```bash
npm install
```

**3. Configure environment variables**

Create a `.env` file in the project root:

```env
GEMINI_API_KEY=your_gemini_api_key

DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=your_mysql_password
DB_NAME=invoiceiq

PORT=3000
APP_URL=http://localhost:3000
FRONTEND_URL=http://localhost:3000

SESSION_SECRET=your_long_random_session_secret

UPLOAD_MAX_MB=10
DB_SSL=false

# Optional: Persistent invoice storage directory for production
# UPLOADS_DIR=
```

Do not commit `.env` or expose API keys, database passwords or session secrets.

**4. Create the MySQL database**

Create the database:

```sql
CREATE DATABASE invoiceiq;
```

The backend initializes the required tables from `backend/config/schema.sql` when the database connection is available.

**5. Create the initial administrator account**

```bash
node backend/scripts/createAdmin.js
```

Follow the prompts to create the administrator account.

**6. Start the application**

```bash
npm run dev
```

Open the application:

http://localhost:3000

### Available scripts

```bash
npm run dev
npm test
npm run build
npm start
```

- `npm run dev` starts the application in development mode.
- `npm test` runs the backend test suite.
- `npm run build` creates the production frontend build.
- `npm start` starts the production server.

## How I checked it works

I used synthetic invoices to check normal, incomplete, inconsistent, duplicate and malformed input.

### Verification log

| Test case | Input / scenario | Observed result |
|---|---|---|
| 1. Valid invoice | NORTHSTAR OFFICE SUPPLIES, NS-2026-1042 | Extracted ₹17,700 total; all 10 validation checks passed. |
| 2. Exact duplicate | Uploaded the same invoice document again | Exact duplicate detected; approval required duplicate acknowledgement and a review note. |
| 3. Incorrect total | BLUEPEAK STATIONERY & IT, BP-2026-2088 | Printed total ₹11,000 differed from calculated total ₹10,620 by ₹380; validation correctly flagged the discrepancy. |
| 4. Missing invoice number | RIVERBEND FACILITY SUPPLIES | Missing required invoice number was identified; 9 of 10 checks passed. |
| 5. Scanned invoice | SUNRISE ELECTRICAL & MAINTENANCE | Scanned PDF extraction returned ₹4,838; all 10 validation checks passed. |
| 6. Corrupted PDF | Malformed PDF document | Extraction failed safely and the failure was recorded in the audit log. |

### Automated tests

The backend test suite covers normalization, numeric and date parsing, financial validation, duplicate detection, file-path security and upload file-signature verification.

**Latest local test results:**

- Total tests: 18
- Passed: 18
- Failed: 0

The production frontend build also completed successfully.

These results reflect local tests and synthetic verification documents. They should not be interpreted as proof of production readiness or testing against the council's live accounting systems.

## How I used AI tools

AI tools were used as development assistants, not as substitutes for understanding or verification.

- **Google AI Studio / Gemini:** Used during application development. Gemini also powers invoice information extraction.
- **ChatGPT:** Used for discussing architecture, debugging, reviewing implementation decisions, developing validation scenarios, preparing tests and improving documentation.
- **Human verification:** I ran the application locally, checked extracted results against the synthetic invoice documents, tested validation and duplicate scenarios, and ran the automated test suite.

The submitted source code and reported test results are my responsibility.

**AI conversation transcript:** [View ChatGPT Development Transcript](https://drive.google.com/file/d/1RyyaptlAvaygGLSN0yH1wvmQlIr9BkVd/view?usp=sharing)

## What I'd do next with more time

1. Integrate with the council's existing accounting and payment systems.
2. Add configurable invoice policies for different tax rules, currencies and supplier formats.
3. Improve OCR confidence scoring and field-level evidence so reviewers can trace extracted values to document regions.
4. Add automated monitoring, backups and persistent production document storage.
5. Conduct a larger evaluation using representative, anonymized council invoices.
6. Strengthen production security, retention policies and operational monitoring.

## Demo

**Demo video:** [Watch InvoiceIQ Demo](https://drive.google.com/file/d/1Lb6omb5kAKsxokYJ9qIG6umSC-f8Rbqf/view?usp=sharing)

**Live deployment:** Not deployed. The application can be run locally using the instructions above.
