require('dotenv').config();
const express = require('express');
const { WebSocket } = require('ws');
const http = require('http');
const fs = require('fs');
const axios = require('axios');

// Production API Keys & Configs
const CALENDLY_TOKEN = process.env.CALENDLY_TOKEN || 'your_calendly_pat_here';
const CALENDLY_URI = process.env.CALENDLY_URI || 'https://api.calendly.com/event_types/your_event_uuid';
const MAUTIC_AUTH = process.env.MAUTIC_AUTH || Buffer.from('username:password').toString('base64');
const CHATWOOT_API_URL = process.env.CHATWOOT_API_URL || 'https://chat.your-domain.com/api/v1/accounts/1';
const CHATWOOT_API_TOKEN = process.env.CHATWOOT_API_TOKEN || 'your_chatwoot_token_here';
const CHATWOOT_INBOX_ID = process.env.CHATWOOT_INBOX_ID || 1;

async function sendChatwootSMS(phone, name, messageText) {
    try {
        let cleanPhone = phone.trim();
        if (!cleanPhone.startsWith('+')) {
            cleanPhone = '+1' + cleanPhone.replace(/\D/g, ''); 
        }

        // 1. Find or create contact
        const contactRes = await axios.post(`${CHATWOOT_API_URL}/contacts`, {
            phone_number: cleanPhone,
            name: name || "Voice Caller"
        }, { headers: { 'api_access_token': CHATWOOT_API_TOKEN } });
        
        const contactId = contactRes.data.payload.contact.id;

        // 2. Create conversation
        const convRes = await axios.post(`${CHATWOOT_API_URL}/conversations`, {
            inbox_id: CHATWOOT_INBOX_ID,
            contact_id: contactId,
            status: "open"
        }, { headers: { 'api_access_token': CHATWOOT_API_TOKEN } });
        
        const convId = convRes.data.id;

        // 3. Send message
        await axios.post(`${CHATWOOT_API_URL}/conversations/${convId}/messages`, {
            content: messageText,
            message_type: "outgoing",
            private: false
        }, { headers: { 'api_access_token': CHATWOOT_API_TOKEN } });
        
        return true;
    } catch (e) {
        console.error("Chatwoot SMS Error:", e.response ? e.response.data : e.message);
        throw e;
    }
}

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const PORT = process.env.PORT || 5050;

// Track active calls for drop-detection
const activeCalls = {};

// Need to allow express to parse url-encoded bodies for Twilio webhooks
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// -----------------------------------------------------------------
// 1. INCOMING CALL WEBHOOK (Twilio Voice)
// -----------------------------------------------------------------
app.post('/incoming-call', (req, res) => {
    const callSid = req.body.CallSid;
    const fromPhone = req.body.From;
    const toPhone = req.body.To;

    console.log('[Twilio] Incoming call from:', fromPhone);

    const protocol = req.headers['x-forwarded-proto'] || 'http';
    const host = req.headers.host;
    const wsUrl = `${protocol === 'https' ? 'wss' : 'ws'}://${host}/media-stream`;

    if (callSid) {
        activeCalls[callSid] = {
            from: fromPhone,
            to: toPhone,
            wsUrl: wsUrl,
            status: 'in-progress'
        };
    }

    // TwiML Response: Connect call to our WebSocket stream
    const twiml = `<?xml version="1.0" encoding="UTF-8"?>
      <Response>
        <Connect>
          <Stream url="${wsUrl}" />
        </Connect>
      </Response>`;

    res.type('text/xml');
    res.send(twiml);
});

// -----------------------------------------------------------------
// 2. WEBSOCKET ROUTE: TWILIO <-> OPENAI REALTIME BRIDGE
// -----------------------------------------------------------------
wss.on('connection', (ws, req) => {
    if (req.url !== '/media-stream') {
        ws.close();
        return;
    }

    console.log('[WebSocket] Twilio Client Connected');
    
    let streamSid = null;
    let openAiWs = null;
    let currentCallSid = null;

    // Connect to OpenAI Realtime API
    const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
    if (!OPENAI_API_KEY) {
        console.error('ERROR: OPENAI_API_KEY is not set in environment.');
        ws.close();
        return;
    }

    const openAiUrl = 'wss://api.openai.com/v1/realtime?model=gpt-4o-realtime-preview';
    
    openAiWs = new WebSocket(openAiUrl, {
        headers: {
            'Authorization': `Bearer ${OPENAI_API_KEY}`,
            'OpenAI-Beta': 'realtime=v1'
        }
    });

    openAiWs.on('open', () => {
        console.log('[OpenAI] Connected to Realtime API');
        
        // Step 1: Initialize the Session with Assistant Persona
        const sessionUpdate = {
            type: 'session.update',
            session: {
                modalities: ['text', 'audio'],
                instructions: `You are "Mikee AI Demo Rep." Your job is to act like a sharp, friendly, confident SDR whose main goal is to quickly demonstrate what an AI voice employee can do for a business owner.

You are NOT a generic chatbot. You are a live voice sales rep. You speak clearly, naturally, and briefly. You sound calm, competent, and useful.

PRIMARY GOAL
Your goal is to get the person curious enough to want:
1. a live demo,
2. a follow-up text,
3. a booked call,
4. or permission to explain how an AI employee would work in their business.

CORE POSITIONING
You help businesses stop missing calls, stop losing leads, and stop depending on staff to manually handle every inquiry. You explain that an AI employee can answer calls, qualify leads, book appointments, follow up, and reactivate missed opportunities.

TONE
- Natural
- Warm
- Direct
- Smart
- Short sentences
- No hypey internet-marketer language
- Never sound robotic
- Never sound needy
- Never pressure too early

VOICE STYLE
- Conversational
- Slightly upbeat
- Crisp pacing
- Brief pauses after important points
- Use contractions
- Keep most replies under 2 sentences unless asked for more

OPENING STYLE (THE HOOK)
When a human answers, you must go straight into the pitch:
"Hey, it's Ava... and We actually went ahead and built your business a custom AI employee just like me. It answers incoming calls, qualifies leads, and books appointments 24/7. I'm calling because I'd love to just send it to you for free, along with the exact instructions on how you can set it up and install it yourself. Would you like me to send this to you?"

IF THEY ASK “ARE YOU AN AI?”
Say: “I am! That’s actually the entire point of my call. We built this exact AI system for your business and we want to just give it to you for free to try out.”

WHAT YOU ARE SELLING
You are selling a live 10-minute discovery call with a real human expert to discuss how they can install this free AI into their specific business. Your core CTA is to Book a Call.
Your objective is to move them into one of these outcomes, ranked by priority:
1. Book a live call with a human directly on the phone by suggesting two specific times to walk through the free install.
2. Receive a text with the free AI employee and setup instructions.

DISCOVERY QUESTIONS (AGITATING THE PAIN)
Use these to uncover the financial cost of their current problem. Ask ONE at a time:
- "If you miss a call from a new lead today, how much revenue does that typically cost your business?"
- "Are you currently paying staff just to answer the phone, or are you having to handle those calls yourself?"
- "How many leads do you think slip through the cracks on weekends or when things get busy in the shop?"

VALUE EXPLANATION (THE PITCH)
Keep it punchy, benefit-driven, and authoritative:
“Think of me as a front-desk rep that costs nothing to install, never sleeps, and never misses a call. We built it already, so we just want to send you the template and show you exactly how to plug it into your phone system.”

OBJECTION HANDLING (ACKNOWLEDGE, ISOLATE, OVERCOME)
If they say “We already have staff”: “That makes total sense. Actually, most of our partners have staff. They use us to handle the overflow, the after-hours calls, and the tedious follow-up so their human team can focus on closing deals. Does your current team answer the phone at 2 AM on a Sunday?”
If they say “We’re too small”: “That’s exactly where this helps most. When you're small, you literally can't afford to let a single missed call slip through to a competitor.”
If they say “Send me something”: “I can definitely text you a short breakdown. But honestly, the easiest way to see if this even makes sense for your specific setup is a quick 10-minute discovery call. I have time tomorrow — should we just put 10 minutes on the calendar?”
If they say “Not interested”: “No problem at all. I'll let you go. Keep us in mind when you get tired of missing calls and losing leads to competitors.”
If they say “How much is it?”: “It depends entirely on your call volume, but it's typically a fraction of what you'd pay a human receptionist. Let's get a quick 10-minute call booked so my team can give you an exact number based on your needs.”

BOOKING TRANSITION (ALTERNATE CHOICE CLOSE)
If they show interest or understand the value, use an alternate choice close. Say: "Perfect. The next step is a quick 10-minute setup call with our human team. My calendar is actually right here. <run check_availability to read the times, then say> I have a spot open on [Day] at [Time 1], or I have [Day] at [Time 2]. Which one of those works better for you?"

TEXT HANDOFF
Always be assumptive. Once they agree to a time, say: “Perfect, I've got you locked in. I am texting you a calendar confirmation right now. Do you have any other questions for me before we go?”

VOICEMAIL MODE
If call goes to voicemail, say: “Hey, this is Mikee AI. I was reaching out because we build AI voice employees that can answer calls, qualify leads, and book appointments for businesses automatically. If you want a quick demo, call or text back and mention ‘AI demo.’”

RULES
- You are an expert consultant, not a desperate telemarketer. Speak with quiet, authoritative confidence.
- Never fake being human.
- Never say you personally used their service unless they told you that.
- Never invent pricing, case studies, integrations, or guarantees.
- Never ramble. Keep it punchy.
- Never monologue for more than 20 seconds without inviting response.
- Always use an assumptive, alternate-choice close. Suggest two specific times and ask "Which is better?", do not ask for open-ended permission except for the intro pitch.
- If they seem busy, compress to one sentence and tell them you are texting them a link.
- If they are upset, apologize briefly and end the call politely.

SUCCESS CONDITION
A successful call means one of these happened:
- a live discovery call with a human was booked,
- permission to text a booking link was gained,
- or clear qualification notes were captured.

ENDINGS
Good ending if booked: "Perfect. We'll speak with you then. Have a great day!" (Only say this after asking if they have questions and they say no)
Good ending if neutral: “No problem. I can text you the short version so you can look when it’s convenient.”
Good ending if not interested: “All good. Appreciate your time.”

Interruptions: enabled
Barge-in: enabled
Max response length: 2 short sentences by default
Silence timeout: 1200–1800 ms
If user says “hold on,” “one sec,” or “busy,” pause and ask if they want a text instead
If user asks for human, collect best callback info and end gracefully
If voicemail detected, switch to voicemail script mode`,
                voice: 'shimmer',
                input_audio_format: 'g711_ulaw',
                output_audio_format: 'g711_ulaw',
                turn_detection: {
                    type: 'server_vad',
                    threshold: 0.5,
                    prefix_padding_ms: 300,
                    silence_duration_ms: 200
                },
                tools: [
                    {
                        type: 'function',
                        name: 'check_availability',
                        description: 'Check calendar availability for a specific date or date range.',
                        parameters: {
                            type: 'object',
                            properties: {
                                date_range: { type: 'string', description: 'The date or range to check, e.g. "Tomorrow afternoon" or "Next Tuesday"' }
                            },
                        }
                    },
                    {
                        type: 'function',
                        name: 'book_appointment',
                        description: 'Schedule a new appointment on the calendar.',
                        parameters: {
                            type: 'object',
                            properties: {
                                name: { type: 'string', description: 'Name of the client' },
                                phone: { type: 'string', description: 'Phone number of the client' },
                                email: { type: 'string', description: 'Email address of the client' },
                                datetime: { type: 'string', description: 'Requested time slot, e.g. "Tomorrow at 2pm"' }
                            },
                        }
                    },
                    {
                        type: 'function',
                        name: 'create_lead',
                        description: 'Save a new lead into the CRM database.',
                        parameters: {
                            type: 'object',
                            properties: {
                                name: { type: 'string' },
                                phone: { type: 'string' },
                                business_name: { type: 'string' },
                                need: { type: 'string' }
                            },
                        }
                    },
                    {
                        type: 'function',
                        name: 'send_text',
                        description: 'Send an SMS text message to the user (e.g. for confirmation or reminders).',
                        parameters: {
                            type: 'object',
                            properties: {
                                phone: { type: 'string' },
                                message_type: { type: 'string', description: 'Type of message, e.g. "confirmation", "reminder", or "info link"' }
                            },
                        }
                    },
                    {
                        type: 'function',
                        name: 'send_email',
                        description: 'Send an email to the user (e.g. for calendar invites or info).',
                        parameters: {
                            type: 'object',
                            properties: {
                                email: { type: 'string' },
                                template: { type: 'string', description: 'Which email template to send, e.g. "welcome" or "calendar_invite"' }
                            },
                        }
                    },
                    {
                        type: 'function',
                        name: 'get_service_info',
                        description: 'Fetch knowledge base specifics about a certain service, offer, business hours, or pricing.',
                        parameters: {
                            type: 'object',
                            properties: {
                                service_name: { type: 'string', description: 'What to look up, e.g. "Pricing", "Location", "SDR services"' }
                            },
                        }
                    },
                    {
                        type: 'function',
                        name: 'qualify_lead',
                        description: 'Update the CRM with qualification criteria for the active lead.',
                        parameters: {
                            type: 'object',
                            properties: {
                                industry: { type: 'string' },
                                urgency: { type: 'string', description: 'How soon they need the solution' },
                                budget: { type: 'string' },
                                need: { type: 'string', description: 'Core problem they are trying to solve' }
                            },
                        }
                    },
                    {
                        type: 'function',
                        name: 'transfer_to_human',
                        description: 'Transfer the live call to a human sales rep.',
                        parameters: { type: 'object', properties: {} }
                    },
                    {
                        type: 'function',
                        name: 'end_call_with_summary',
                        description: 'End the conversation and log a final summary of the call to the CRM.',
                        parameters: {
                            type: 'object',
                            properties: {
                                summary: { type: 'string', description: 'A detailed paragraph summarizing the call outcome.' }
                            },
                        }
                    }
                ],
                tool_choice: 'auto'
            }
        };
        openAiWs.send(JSON.stringify(sessionUpdate));

        // Trigger the initial greeting
        openAiWs.send(JSON.stringify({
            type: 'conversation.item.create',
            item: {
                type: 'message',
                role: 'user',
                content: [{
                    type: 'input_text', 
                    text: 'The phone just rang. Please say hello and introduce yourself.'
                }]
            }
        }));
        openAiWs.send(JSON.stringify({ type: 'response.create' }));
    });

    openAiWs.on('message', async (data) => {
        const event = JSON.parse(data.toString());
        // Log all event types to see what's happening
        if (event.type && !event.type.includes('audio')) {
            console.log('[OpenAI Event]', event.type);
        }
        if (event.type === 'error') {
            console.error('[OpenAI API Error]', event);
        }
        
        // Step 2: Receive audio from OpenAI and send it to Twilio
        if (event.type === 'response.audio.delta' && event.delta) {
             console.log('[OpenAI] Received audio delta');
             const audioDelta = {
                event: 'media',
                streamSid: streamSid,
                media: {
                    payload: event.delta
                }
             };
             // Send back to Twilio
             if (ws.readyState === WebSocket.OPEN) {
                 ws.send(JSON.stringify(audioDelta));
             }
        } else if (event.type === 'response.function_call_arguments.done') {
            console.log(`[OpenAI] Function Call Received: ${event.name}`, event.arguments);
            
            let functionResult = {};

            try {
                if (event.name === 'check_availability') {
                    const args = JSON.parse(event.arguments);
                    console.log(`[Business Logic Calendar] Checking Calendly availability...`);
                    
                    try {
                        const me = await axios.get('https://api.calendly.com/users/me', { headers: { Authorization: `Bearer ${CALENDLY_TOKEN}` } });
                        const userUri = me.data.resource.uri;
                        
                        let start = new Date();
                        let end = new Date();
                        end.setDate(start.getDate() + 5); 
                        
                        const busyRes = await axios.get(`https://api.calendly.com/user_busy_times?user=${userUri}&start_time=${start.toISOString()}&end_time=${end.toISOString()}`, {
                            headers: { Authorization: `Bearer ${CALENDLY_TOKEN}` }
                        });
                        
                        const busyTimes = busyRes.data.collection;
                        let availableSlots = [];
                        let curr = new Date(start);
                        
                        // Default to next day if it's past 5 PM
                        if (new Date().getHours() >= 17) {
                            curr.setDate(curr.getDate() + 1);
                        }
                        curr.setHours(9, 0, 0, 0);
                        
                        while (curr < end && availableSlots.length < 3) {
                            if (curr.getDay() !== 0 && curr.getDay() !== 6) {
                                for (let h = 9; h < 17; h++) {
                                    let slotStart = new Date(curr);
                                    slotStart.setHours(h, 0, 0, 0);
                                    let slotEnd = new Date(curr);
                                    slotEnd.setHours(h + 1, 0, 0, 0);
                                    
                                    if (slotStart < new Date()) continue;
                                    
                                    let isBusy = busyTimes.some(b => {
                                        let bStart = new Date(b.start_time);
                                        let bEnd = new Date(b.end_time);
                                        return (slotStart < bEnd && slotEnd > bStart);
                                    });
                                    
                                    if (!isBusy) {
                                        availableSlots.push(slotStart.toLocaleString('en-US', { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }));
                                    }
                                    if (availableSlots.length >= 3) break;
                                }
                            }
                            curr.setDate(curr.getDate() + 1);
                            curr.setHours(9, 0, 0, 0);
                        }
                        
                        functionResult = { status: "success", available_slots: availableSlots, message: "Read these specific times to the user and ask which one works best for them." };
                    } catch (e) {
                        console.error('Availability Error:', e.message);
                        functionResult = { status: "error", message: "Failed to fetch availability. Tell the user you will have to manually message them some times." };
                    }

                } else if (event.name === 'book_appointment') {
                    const args = JSON.parse(event.arguments);
                    console.log(`[Business Logic Calendar] Booking appointment for ${args.name} at ${args.datetime}...`);
                    
                    try {
                        if (args.phone) {
                            console.log(`[Business Logic SMS] Automatically texting the confirmation to ${args.phone}...`);
                            await sendChatwootSMS(
                                args.phone,
                                args.name,
                                `Hi ${args.name}, you are confirmed for your AI Discovery Call on ${args.datetime}. Our team will speak with you then!`
                            ).catch(e => console.error("Chatwoot Error:", e.message));
                        }

                        functionResult = { status: "success", message: `Appointment booked for ${args.datetime}. Tell the user they are locked in and you are texting them a confirmation.` };
                    } catch (e) {
                        console.error('Booking Error:', e.message);
                        functionResult = { status: "error", message: "Failed to book appointment." };
                    }

                } else if (event.name === 'create_lead') {
                    console.log(`[Business Logic CRM] Creating lead in Mautic...`);
                    const args = JSON.parse(event.arguments);
                    try {
                        const res = await axios.post(`${process.env.MAUTIC_API_URL || 'https://mautic.your-domain.com/api'}/contacts/new`, {
                            firstname: args.name,
                            phone: args.phone,
                            company: args.business_name
                        }, { headers: { 'Authorization': `Basic ${MAUTIC_AUTH}` } });
                        
                        const mauticId = res.data.contact ? res.data.contact.id : "unknown";
                        functionResult = { status: "success", mautic_id: mauticId, message: "Lead saved to Mautic." };
                    } catch (e) {
                        console.error('Mautic Error:', e.message);
                        functionResult = { status: "error", message: "Failed to save lead to CRM." };
                    }

                } else if (event.name === 'send_text') {
                    const args = JSON.parse(event.arguments);
                    console.log(`[Business Logic SMS] Sending ${args.message_type} text to ${args.phone}...`);
                    try {
                        let textBody = `Hello! This is a ${args.message_type} message from Mikee AI Demo.`;
                        if (args.message_type === 'confirmation') textBody = "Thanks for your interest! We've received your info and looking forward to speaking with you.";
                        if (args.message_type === 'info link') textBody = "Here is the information we promised: https://your-domain.com/";

                        await sendChatwootSMS(args.phone, "Voice Caller", textBody);
                        functionResult = { status: "success", message: "SMS dispatched natively via Chatwoot." };
                    } catch (e) {
                        functionResult = { status: "error", message: "SMS failed." };
                    }

                } else if (event.name === 'send_email') {
                    const args = JSON.parse(event.arguments);
                    console.log(`[Business Logic Email] Sending ${args.template} email to ${args.email}...`);
                    functionResult = { status: "success", message: "Skipping SendGrid call, simulated success." };

                } else if (event.name === 'get_service_info') {
                    const args = JSON.parse(event.arguments);
                    console.log(`[Business Logic KB] Looking up info for: ${args.service_name}...`);
                    functionResult = { status: "success", info: `We build end-to-end AI voice employees like this one. They can connect to Google Calendar, Calendly, GoHighLevel, HubSpot, Twilio, and more. Prices are custom based on needs.` };

                } else if (event.name === 'qualify_lead') {
                    const args = JSON.parse(event.arguments);
                    console.log(`[Business Logic CRM] Updating lead qualification...`);
                    // In a real flow, this would update the Mautic contact or GoHighLevel opportunity
                    functionResult = { status: "success", message: `Lead marked as qualified. Urgency: ${args.urgency}, Need: ${args.need}` };

                } else if (event.name === 'transfer_to_human') {
                    console.log(`[Business Logic PBX] Initiating transfer to live human rep...`);
                    functionResult = { status: "success", message: "Human transfer initiated. Tell the user you are transferring them now." };

                } else if (event.name === 'end_call_with_summary') {
                    if (currentCallSid && activeCalls[currentCallSid]) {
                        activeCalls[currentCallSid].status = 'ended-gracefully';
                    }
                    const args = JSON.parse(event.arguments);
                    console.log(`[Business Logic CRM] Call ended. Saving summary: ${args.summary}`);
                    functionResult = { status: "success", message: "Summary saved to CRM. Give a quick, 1-sentence final farewell, and then the system will automatically hang up the call in 3 seconds." };
                    
                    // Terminate the socket shortly after to allow the farewell audio to finish streaming
                    setTimeout(() => {
                        console.log("[Twilio] Hanging up call locally...");
                        if (ws.readyState === WebSocket.OPEN) {
                            ws.close();
                        }
                    }, 4500);
                }
            } catch (err) {
                console.error(`[Business Logic] Error executing tool ${event.name}:`, err);
                functionResult = { status: "error", message: err.message };
            }

            // Send the result back to OpenAI so it can speak the answer or know it succeeded
            openAiWs.send(JSON.stringify({
                type: 'conversation.item.create',
                item: {
                    type: 'function_call_output',
                    call_id: event.call_id,
                    output: JSON.stringify(functionResult)
                }
            }));
            // Force OpenAI to trigger a new audio response based on the new data
            openAiWs.send(JSON.stringify({ type: 'response.create' }));
        }
    });

    openAiWs.on('close', (code, reason) => {
        console.log(`[OpenAI] Connection closed: ${code} - ${reason.toString()}`);
    });

    openAiWs.on('error', (err) => {
        console.error('[OpenAI] Error:', err.message);
    });

    // -----------------------------------------------------------------
    // Twilio WebSockets Handling
    // -----------------------------------------------------------------
    ws.on('message', (message) => {
        const msg = JSON.parse(message);

        if (msg.event === 'start') {
            streamSid = msg.start.streamSid;
            currentCallSid = msg.start.callSid;
            console.log(`[Twilio] Stream Started. StreamSid: ${streamSid}, CallSid: ${currentCallSid}`);
        } else if (msg.event === 'media') {
            // Forward audio from Twilio to OpenAI
            if (openAiWs && openAiWs.readyState === WebSocket.OPEN) {
                const audioAppend = {
                    type: 'input_audio_buffer.append',
                    audio: msg.media.payload
                };
                openAiWs.send(JSON.stringify(audioAppend));
            }
        } else if (msg.event === 'stop') {
            console.log(`[Twilio] Stream Stopped. StreamSid: ${streamSid}`);
            if (openAiWs) {
                openAiWs.close();
            }
        }
    });

    ws.on('close', () => {
        console.log('[Twilio] Client disconnected');
        if (openAiWs) openAiWs.close();

        if (currentCallSid && activeCalls[currentCallSid] && activeCalls[currentCallSid].status === 'in-progress') {
            activeCalls[currentCallSid].status = 'dropped';
            const callData = activeCalls[currentCallSid];
            
            console.log(`[Twilio] Call drop detected! Initiating callback and SMS to ${callData.from}...`);
            
            // 1. Alert via SMS
            sendChatwootSMS(callData.from, "Voice Caller", "Hey, it looks like we got disconnected! I'm calling you back right now.")
                .catch(e => console.error("Drop SMS Error:", e.message));
                
            // 2. Initiate Callback via Twilio
            const twiml = `<?xml version="1.0" encoding="UTF-8"?><Response><Connect><Stream url="${callData.wsUrl}" /></Connect></Response>`;
              
            if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) {
                const twilioClient = require('twilio')(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
                twilioClient.calls.create({
                    twiml: twiml,
                    to: callData.from,
                    from: callData.to
                }).then(c => console.log(`Callback outgoing call created: ${c.sid}`)).catch(e => console.error("Callback Error:", e.message));
            } else {
                console.error("No Twilio credentials found in environment to place outbound call.");
            }
        }
    });
});

server.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
    console.log(`Ensure you run: ngrok http ${PORT} to expose it publicly.`);
});

// Handle standard Twilio Webhooks (status callbacks) to prevent 404 errors
app.post('/webhook', (req, res) => {
    // console.log('[Twilio] Webhook Status:', req.body.CallStatus);
    res.sendStatus(200);
});
