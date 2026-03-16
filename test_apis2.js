const axios = require('axios');

async function testCalendlyLink() {
    try {
        console.log("Testing Calendly Link Generation...");
        const token = process.env.CALENDLY_TOKEN || "your_calendly_pat";
        const owner = process.env.CALENDLY_URI || "https://api.calendly.com/event_types/your_event_uuid";
        const res = await axios.post('https://api.calendly.com/scheduling_links', {
            max_event_count: 1,
            owner: owner,
            owner_type: "EventType"
        }, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        console.log("Calendly Link:", res.data.resource.booking_url);
    } catch(e) { console.error("Calendly Error:", e.response ? e.response.data : e.message); }
}

testCalendlyLink();
