const axios = require('axios');

async function testSMS() {
    try {
        console.log("Testing SMSHub...");
        const res = await axios.post('https://reception.your-domain.com/tools/send-sms', {
            to: "+1234567890",
            message: "Test SMS from NodeJS"
        });
        console.log("SMS Res:", res.status);
    } catch(e) { console.error("SMS Error:", e.message); }
}

async function testCalendly() {
    try {
        console.log("\nTesting Calendly...");
        const token = process.env.CALENDLY_TOKEN || "your_calendly_pat";
        const res = await axios.get('https://api.calendly.com/users/me', {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        console.log("Calendly Res:", res.data.resource.name);
    } catch(e) { console.error("Calendly Error:", e.response ? e.response.data : e.message); }
}

async function testMautic() {
    try {
        console.log("\nTesting Mautic...");
        const auth = Buffer.from('admin:admin_password123').toString('base64');
        const res = await axios.get('https://mautic.mikee.ai/api/contacts', {
            headers: { 'Authorization': `Basic ${auth}` }
        });
        console.log("Mautic Contacts:", res.data.total);
    } catch(e) { console.error("Mautic Error:", e.response ? e.response.data : e.message); }
}

async function run() {
    await testSMS();
    await testCalendly();
    await testMautic();
}
run();
