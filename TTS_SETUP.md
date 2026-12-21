# Inquire-X — Multilingual Text-to-Speech Setup (Sarvam AI)

Inquire-X uses **Sarvam AI Bulbul** (`bulbul:v4-flash` by default) to generate natural, multilingual speech directly from the authenticated NestJS backend (`apps/api`) — with **no local GPU required**, **no separate Python microservice**, and **zero API keys exposed to the browser**.

---

## 1. Sarvam AI Account Setup & API Key

1. Sign up at [dashboard.sarvam.ai](https://dashboard.sarvam.ai) and verify your account.
2. Open **API Keys** in the Sarvam Dashboard and click **Create API Key**.
3. Copy your `api-subscription-key` value (never commit it to git or place it in `apps/web`).

### Free Credits & Verified Pricing (Official Sarvam Docs)

- **Free Signup Credits:** Every verified Sarvam account receives **₹100 in free universal credits** upon registration (these credits do not expire and work across Sarvam APIs).
- **Bulbul V4 Flash (`bulbul:v4-flash`, default):** **₹2.00 per 1,000 characters** on Pay-As-You-Go (₹0/month; volume tier discounts down to ₹1.60/1k chars). Your ₹100 free credit covers **~50,000 characters** of speech synthesis.
- **Bulbul V3 (`bulbul:v3`, optional fallback):** **₹3.00 per 1,000 characters** on Pay-As-You-Go.
- *Always confirm current pricing at [sarvam.ai/pricing](https://www.sarvam.ai/pricing) before high-volume production launch.*

---

## 2. Environment Configuration

Add the following variables to **`apps/api/.env`** (gitignored; see [.env.example](file:///d:/Inquire-X/.env.example)):

```env
# Required to enable live Sarvam AI speech synthesis
SARVAM_API_KEY=your_sarvam_api_subscription_key

# Optional overrides (defaults shown)
SARVAM_TTS_MODEL=bulbul:v4-flash
SARVAM_TTS_SPEAKER=simran_en_customer
SARVAM_TTS_CODEC=mp3
SARVAM_TTS_SAMPLE_RATE=22050
SARVAM_TTS_TIMEOUT_MS=25000
SARVAM_TTS_MAX_TEXT_LENGTH=2500
```

> **Security:** `SARVAM_API_KEY` is read exclusively by `apps/api/src/tts/tts.module.ts`. It is never returned to the frontend or logged.

---

## 3. Running Locally

1. Ensure `SARVAM_API_KEY` is set in `apps/api/.env`.
2. Build and start the backend & frontend:
   ```powershell
   pnpm build:api
   pnpm --filter @inquire-x/api start

   pnpm build:web
   pnpm --filter @inquire-x/web start
   ```
3. Open **http://localhost:3000/user/dashboard**, sign in, ask the AI Assistant any question (in English, Hindi, Kannada, or mixed text), and click **Listen** under the assistant response.
4. Customize speech language (`Auto-detect` or manual override), voice persona, and pace in **Settings → Voice & Read Aloud** or via the compact language selector right next to **Listen**.

---

## 4. Supported Languages

Primary launch languages:
- **English (India)** — `en-IN`
- **Hindi** — `hi-IN`
- **Kannada** — `kn-IN`

Extensible Indian languages already wired in `apps/api/src/tts/tts.constants.ts`:
- **Tamil** — `ta-IN`
- **Telugu** — `te-IN`
- **Malayalam** — `ml-IN`
- **Bengali** — `bn-IN`
- **Marathi** — `mr-IN`
- **Gujarati** — `gu-IN`
- **Punjabi** — `pa-IN`
- **Odia** — `od-IN`

### Mixed-Language Handling

- When language is set to `auto` (default), Inquire-X detects the dominant script of the assistant's response without translating the text.
- Indic responses containing English legal or technical terms (e.g., `Section 420`, `Supreme Court`, `FIR`, `PDF`, `OTP`) are still routed to the Indic BCP-47 code (`hi-IN`, `kn-IN`, etc.) so Sarvam's native code-mixed pronunciation works naturally.
- Users can override the detected language directly next to **Listen** or in **Settings → Voice & Read Aloud**.

---

## 5. Model & Verified Voice Configuration

Sarvam AI's `bulbul:v4-flash` uses persona IDs (`<name>_<lang>_<style>`), whereas `bulbul:v3` uses flat speaker names. Inquire-X strictly validates speaker compatibility against `SARVAM_TTS_MODEL` so mismatched IDs never cause provider 400 errors.

| Model | Verified Speaker IDs |
|---|---|
| `bulbul:v4-flash` (default) | `simran_en_customer` (default), `shubh_hi_customer`, `kavya_hi_conversational`, `aditya_hi_conversational`, `shubh_enhi_ads` |
| `bulbul:v3` | `simran`, `shubh`, `priya`, `aditya` |

---

## 6. Backend API Contract

Both endpoints require standard Inquire-X cookie authentication (`JwtCookieAuthGuard`) and CSRF validation on `POST`.

### `GET /api/v1/tts/config`

Returns public configuration (whether `SARVAM_API_KEY` is configured, active model, supported languages, and verified speakers for that model).

### `POST /api/v1/tts/speak`

Rate-limited to **25 requests / minute** per client and backed by an in-memory LRU cache (`100` entries / `30 MB` / `30 min` TTL, keyed by model + language + speaker + pace + codec + normalized text).

**Request JSON:**
```json
{
  "text": "Hello, how can I help you today?",
  "language": "en-IN",
  "speaker": "simran_en_customer",
  "pace": 1.0
}
```

- `text` (required): 1–2,500 characters (long assistant answers are automatically split on sentence boundaries by the frontend player).
- `language` (optional): `"auto"` (default) or any supported BCP-47 code (`en-IN`, `hi-IN`, `kn-IN`, etc.).
- `speaker` (optional): verified speaker ID for the active model.
- `pace` (optional): `0.5` to `2.0` (default `1.0`).

**Success Response (`200 OK`):**
- Binary audio stream (`Content-Type: audio/mpeg` for `mp3`, or `audio/wav` for `wav`) decoded from Sarvam's base64 `audios[0]` response.
- Headers: `X-TTS-Language`, `X-TTS-Model`, `X-TTS-Speaker`, `X-TTS-Cache` (`HIT` or `MISS`).

**Error Responses:**
- `400`: Empty text, text > 2,500 chars, unsupported language, or incompatible speaker.
- `401`: Unauthenticated request.
- `429`: Rate limit reached (local or provider).
- `502`: Provider auth error, network failure, or invalid audio payload.
- `503`: `SARVAM_API_KEY` not configured on backend.
- `504`: Sarvam request timed out.

---

## 7. Automated Testing

Run the automated TTS verification suite (uses an embedded Sarvam contract mock — zero credits spent):

```powershell
pnpm --filter @inquire-x/api exec tsx src/scripts/verify-tts.ts
```

To also verify live Sarvam AI synthesis across English (`en-IN`), Hindi (`hi-IN`), and Kannada (`kn-IN`) once `SARVAM_API_KEY` is set in `apps/api/.env`:

```powershell
pnpm --filter @inquire-x/api exec tsx src/scripts/verify-tts.ts --live
```

---

## 8. Troubleshooting

| Issue | Likely Cause & Fix |
|---|---|
| `503 TTS_NOT_CONFIGURED` / Settings shows `API Key Not Configured` | Add `SARVAM_API_KEY=...` to `apps/api/.env` and restart `apps/api`. |
| `502 TTS_PROVIDER_AUTH_ERROR` | Check that `SARVAM_API_KEY` is valid and active in the Sarvam Dashboard. |
| `400 UNSUPPORTED_SPEAKER` | Ensure `SARVAM_TTS_SPEAKER` matches `SARVAM_TTS_MODEL` (`bulbul:v4-flash` persona IDs vs `bulbul:v3` flat names). |
| `429 TTS_PROVIDER_RATE_LIMITED` | Wait a few seconds and click **Retry**; cached audio replays instantaneously without hitting Sarvam again. |
| Browser blocks audio playback | Click **Retry** directly (browsers require a user click gesture before starting `<audio>`). |
