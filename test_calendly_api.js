const axios = require('axios');
const token = process.env.CALENDLY_TOKEN || "your_calendly_pat";

async function getAvailableSlots() {
    try {
        const me = await axios.get('https://api.calendly.com/users/me', { headers: { Authorization: `Bearer ${token}` } });
        const userUri = me.data.resource.uri;
        
        let start = new Date();
        let end = new Date();
        end.setDate(start.getDate() + 3); // Look 3 days ahead
        
        const busyRes = await axios.get(`https://api.calendly.com/user_busy_times?user=${userUri}&start_time=${start.toISOString()}&end_time=${end.toISOString()}`, {
            headers: { Authorization: `Bearer ${token}` }
        });
        
        const busyTimes = busyRes.data.collection;
        
        // Very basic availability generation 
        // Assume working hours 9 AM to 5 PM EST
        let availableSlots = [];
        let curr = new Date(start);
        curr.setHours(9, 0, 0, 0);
        
        // Skip today if it's already past 5 PM
        if (new Date().getHours() >= 17) {
            curr.setDate(curr.getDate() + 1);
        }
        
        while (curr < end) {
            // Only weekdays
            if (curr.getDay() !== 0 && curr.getDay() !== 6) {
                // Generate 1-hour slots
                for (let h = 9; h < 17; h++) {
                    let slotStart = new Date(curr);
                    slotStart.setHours(h, 0, 0, 0);
                    let slotEnd = new Date(curr);
                    slotEnd.setHours(h + 1, 0, 0, 0);
                    
                    if (slotStart < new Date()) continue; // Skip past slots
                    
                    let isBusy = busyTimes.some(b => {
                        let bStart = new Date(b.start_time);
                        let bEnd = new Date(b.end_time);
                        return (slotStart < bEnd && slotEnd > bStart);
                    });
                    
                    if (!isBusy) {
                        availableSlots.push(slotStart.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }));
                    }
                    if (availableSlots.length >= 3) break;
                }
            }
            if (availableSlots.length >= 3) break;
            curr.setDate(curr.getDate() + 1);
        }
        
        console.log("Next 3 Available Slots:", availableSlots);
    } catch(e) {
        console.error(e.response ? e.response.data : e.message);
    }
}
getAvailableSlots();
