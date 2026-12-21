# Inquire-X

**Understand Your Rights. Find the Right Advocate. Make Informed Decisions.**

Inquire-X is an AI-powered bilingual (English & Hindi) legal assistance and legal-practice collaboration platform for India.

## Current Status

- **`apps/web`** (Next.js 15 App Router + TypeScript + Tailwind CSS): User-side Landing Page (`/`) with live Dot-Matrix Hands `<canvas>` hero, bilingual English/Hindi toggle, illustrative AI preview, Free Legal Aid (NALSA) section, and linked legal/user portal pages.
- See [docs/IMPLEMENTATION_STATUS.md](./docs/IMPLEMENTATION_STATUS.md) for phased progress across `apps/web`, `apps/api` (NestJS), and `apps/ai-service` (FastAPI).

## Local Setup

### Prerequisites
- Node.js >= 20
- pnpm >= 10

### Commands
```powershell
pnpm install
pnpm dev:web        # Starts Next.js frontend at http://localhost:3000
pnpm typecheck:web  # Type-checks apps/web
pnpm build:web      # Production build of apps/web
```

## Legal Disclaimer
Inquire-X provides general legal information and AI-assisted document explanations. AI outputs may be incomplete or incorrect and are not a substitute for advice from a qualified advocate.
