<div align="center">
  <h1>🎙️ Self-Hosted AI Voice Agent</h1>
  <p><strong>Open-Source OpenAI Realtime Caller integrated with Twilio, Calendly, and CRM.</strong></p>

  [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
  [![Node.js](https://img.shields.io/badge/Node.js-v18+-green.svg)](https://nodejs.org/)
  [![OpenAI Realtime](https://img.shields.io/badge/OpenAI-Realtime_v1-black.svg)](https://platform.openai.com/docs/guides/realtime)
  
  <br />
  <h3>Stop missing calls. Stop losing leads. Automate your front desk 24/7.</h3>
  <br />
</div>

## 🚀 Overview

This repository provides a production-ready, self-hosted Node.js application that bridges the **Twilio Voice WebSockets API** natively with the **OpenAI Realtime API**. 

Unlike generic chatbots, this is a **sub-200ms latency voice agent** capable of answering inbound calls, making outbound dials, handling objections, qualifying leads, and interacting natively with third-party software (CRMs, Calendars, SMS) during the live call.

### 🌟 Key Features

- **⚡ Ultra-Low Latency:** Streams raw `g711_ulaw` audio directly between Twilio and OpenAI without intermediate processing delays.
- **📅 Native Calendly Integration:** Generates single-use scheduling links via the Calendly API dynamically mid-conversation.
- **📱 Autonomous SMS Follow-ups:** Automatically triggers SMS or Chatwoot text messages to callers (e.g., sending the calendar link instantly when asked).
- **🗂️ CRM Sync (Mautic):** Extracts Caller ID, Business Name, and specific pain points to dynamically create and qualify CRM profiles.
- **🛡️ Drop Detection:** Detects unexpected WebSocket drops or cell-service failures, proactively sending an SMS apology and instantly calling the user back.

---

## 🏗️ Architecture

1. **Incoming Call:** Twilio receives a call and sends an HTTP POST to `/incoming-call`.
2. **WebSocket Bridge:** Nginx/Express returns TwiML to open a continuous `/media-stream` WebSocket.
3. **Realtime Session:** Node.js connects to `wss://api.openai.com/v1/realtime`, streaming audio concurrently in both directions.
4. **Tool Execution:** When OpenAI detects intent (e.g., "What times are available today?"), it emits a `function_call`. The Node.js server executes the corresponding API (Calendly, CRM, SMS) and injects the JSON result back into the prompt so the AI can read it aloud naturally.

---

## 🛠️ Quickstart Installation

### Prerequisites
- [Node.js](https://nodejs.org/) v18+
- [Twilio Account](https://www.twilio.com/) (with an active phone number)
- [OpenAI Account](https://platform.openai.com/) (Funded API Key)

### 1. Clone & Install
```bash
git clone https://github.com/mikee-ai/self-hosted-ai-agent.git
cd self-hosted-ai-agent
npm install
```

### 2. Configure Environment
Copy the example environment file and fill in your real API credentials:
```bash
cp .env.example .env
```
*(Open `.env` in your editor and add your Twilio SID, OpenAI Key, Calendly PAT, etc.)*

### 3. Start the Server
```bash
node index.js
```
The server will start on port `5050`.

### 4. Expose Locally & Connect to Twilio
If you are developing locally, use `ngrok` or `pinggy` to expose port 5050 securely:
```bash
ssh -p 443 -R0:localhost:5050 -o StrictHostKeyChecking=no -o ServerAliveInterval=30 a.pinggy.io
```
Copy your public HTTPS URL (e.g., `https://random-url.pinggy.io`). Go to your **Twilio Phone Number Configuration**, and set the **"A Call Comes In" Webhook** to:
`https://random-url.pinggy.io/incoming-call`

Call your Twilio number—the AI will answer instantly!

---

## 🏢 Want the Ultimate "Done-For-You" System?

This repository contains the barebones open-source infrastructure to build your own AI receptionist. However, getting this optimized for absolute maximum conversion, maintaining server uptime, and perfectly tuning the prompt engineering takes hundreds of hours of trial and error.

**We can install this exact system into your business for you perfectly.**

At [Mikee AI](https://mikee.ai), we build, deploy, and manage custom AI Voice Employees that integrate deeply into your specific CRM, handle complex PBX routing, and close deals while you sleep.

👉 **[Apply to Work With Mikee AI Today](https://mikee.ai/)**

---

## 📜 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.
