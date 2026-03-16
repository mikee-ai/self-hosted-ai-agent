const twilio = require('twilio');
const client = twilio(process.env.TWILIO_ACCOUNT_SID || 'your_twilio_sid', process.env.TWILIO_AUTH_TOKEN || 'your_twilio_auth_token');

async function update() {
    try {
        const numbers = await client.incomingPhoneNumbers.list({limit: 5});
        for (let number of numbers) {
            console.log("Found number:", number.phoneNumber, number.sid);
            await client.incomingPhoneNumbers(number.sid).update({
                voiceUrl: process.env.TWILIO_VOICE_URL || 'https://vps.your-domain.com/incoming-call'
            });
            console.log("Updated webhook for", number.phoneNumber, "to", process.env.TWILIO_VOICE_URL || 'https://vps.your-domain.com/incoming-call');
        }
    } catch (e) {
        console.error("Error updating numbers:", e);
    }
}

update();
