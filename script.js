// 1. UI ELEMENTS & DOM REFERENCES
const countrySelect = document.getElementById('country');
const stateSelect = document.getElementById('state');
const citySelect = document.getElementById('city');
const saveLocationBtn = document.getElementById('save-location-btn');
const locationDisplay = document.getElementById('location-display');
const locDispHeader = document.getElementById('loc-disp');
const chatMessages = document.getElementById('chat-messages');
const chatForm = document.getElementById('chat-form');
const userInput = document.getElementById('txt');
const sndBtn = document.getElementById('snd');
const micBtn = document.getElementById('mic');
const micNote = document.getElementById('mic-note');
const quickChips = document.getElementById('quickChips');
const rstBtn = document.getElementById('restart-btn');
const cpyBtn = document.getElementById('copy-btn');
const stepsEl = document.getElementById('steps-list');
const resEl = document.getElementById('resources-list');
const muteBtn = document.getElementById('mute-btn');
const muteIco = document.getElementById('mute-icon');
let legalKnowledge = [];
let communityResources = [];

// Load local databases
async function loadDatabases() {
    try {
        const legalRes = await fetch('legal_knowledge.json');
        const legalData = await legalRes.json();
        legalKnowledge = legalData.topics; // based on our JSON structure

        const commRes = await fetch('community_resources.json');
        const commData = await commRes.json();
        communityResources = commData.resources; // based on our JSON structure
    } catch (e) {
        console.error("Failed to load databases:", e);
    }
}

loadDatabases();

function getLocalContext(city) {
    if (!city) return "No specific local resources available. Use general advice.";
    
    // Find resources that match the user's city
    const localRes = communityResources.filter(r => 
        r.location.city.toLowerCase() === city.toLowerCase()
    );

    if (localRes.length === 0) return "No specific local resources found. Advise user to call 211.";

    // Format them into a string the AI can read
    let contextStr = "VERIFIED LOCAL RESOURCES:\n";
    localRes.forEach(r => {
        contextStr += `- ${r.organization}: ${r.phone} | ${r.website} | Services: ${r.services}\n`;
    });
    return contextStr;
}

// 2. APPLICATION STATE & AI CONFIG
const API_KEY = "enter key here"; // Replace with your actual API key
const MODEL_NAME = "llama-3.1-8b-instant"; 

let userLocation = { country: '', state: '', city: '' };
let conv = [];
let steps = [];
let ress = [];
let stage = 'situation';
let done = new Set();
let busy = false;
let muted = false;
let chipsGone = false;

const BASE_API_URL = 'https://countriesnow.space/api/v0.1/countries';
const INIT_MSG = "Hello! I'm Nestor, your community support assistant. I am here to help you navigate financial assistance, housing resources, food banks, and legal aid programs. <br><br> Please let me know what kind of support you or your family are looking for today, or verify your location on the sidebar to filter local resources!";

// 3. LOCATION API HANDLING

async function initCountries() {
    try {
        const response = await fetch(`${BASE_API_URL}`);
        const result = await response.json();
        
        if (result && !result.error) {
            const countries = result.data;
            countries.sort((a, b) => a.country.localeCompare(b.country));
            
            countrySelect.innerHTML = '<option value="">Select Country</option>';
            countries.forEach(country => {
                countrySelect.innerHTML += `<option value="${country.country}">${country.country}</option>`;
            });
        }
    } catch (error) {
        console.error("Error fetching countries:", error);
        countrySelect.innerHTML = '<option value="">Error loading countries</option>';
    }
}

countrySelect.addEventListener('change', async () => {
    const country = countrySelect.value;
    stateSelect.innerHTML = '<option value="">Loading states...</option>';
    stateSelect.disabled = true;
    citySelect.innerHTML = '<option value="">Select City</option>';
    citySelect.disabled = true;
    
    if (!country) return;

    try {
        const response = await fetch(`${BASE_API_URL}/states`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ country })
        });
        const result = await response.json();
        if (result && !result.error && result.data.states) {
            stateSelect.innerHTML = '<option value="">Select State</option>';
            result.data.states.forEach(state => {
                stateSelect.innerHTML += `<option value="${state.name}">${state.name}</option>`;
            });
            stateSelect.disabled = false;
        } else {
            stateSelect.innerHTML = '<option value="">No states found</option>';
        }
    } catch (error) {
        console.error("Error fetching states:", error);
        stateSelect.innerHTML = '<option value="">Error loading states</option>';
    }
});

stateSelect.addEventListener('change', async () => {
    const country = countrySelect.value;
    const state = stateSelect.value;
    citySelect.innerHTML = '<option value="">Loading cities...</option>';
    citySelect.disabled = true;
    
    if (!state) return;

    try {
        const response = await fetch(`${BASE_API_URL}/state/cities`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ country, state })
        });
        const result = await response.json();
        if (result && !result.error && result.data) {
            citySelect.innerHTML = '<option value="">Select City</option>';
            result.data.forEach(city => {
                citySelect.innerHTML += `<option value="${city}">${city}</option>`;
            });
            citySelect.disabled = false;
        } else {
            citySelect.innerHTML = '<option value="">No cities found</option>';
        }
    } catch (error) {
        console.error("Error fetching cities:", error);
        citySelect.innerHTML = '<option value="">Error loading cities</option>';
    }
});

saveLocationBtn.addEventListener('click', () => {
    userLocation.country = countrySelect.value;
    userLocation.state = stateSelect.value;
    userLocation.city = citySelect.value;
    
    if (userLocation.country || userLocation.state || userLocation.city) {
        const locString = [userLocation.city, userLocation.state, userLocation.country].filter(Boolean).join(', ');
        locationDisplay.innerHTML = `✓ ${locString}`;
        locDispHeader.textContent = `Localized: ${locString}`;
        appendMessage('bot', `Location set to <b>${locString}</b>. What's going on with your housing?`);
    } else {
        locationDisplay.textContent = '';
        locDispHeader.textContent = 'Set your location to get started';
        alert('Please select a valid location.');
    }
});

// 4. AI CHAT SERVICES (GROQ API)

async function callAI(text) {
    const localDataString = getLocalContext(userLocation.city);
    // System instruction to guide Groq API to return proper JSON
    const systemInstruction = `
    You are NestorAI, an empathetic and highly knowledgeable housing navigator.
    The user is currently located in: ${userLocation.city}, ${userLocation.state}, ${userLocation.country}.
    Provide local guidance based on this location if possible. Do NOT give official legal advice.
    
    CRITICAL INSTRUCTION: 
    DO NOT hallucinate or make up phone numbers, websites, or organizations. 
    You must ONLY recommend resources from the "VERIFIED LOCAL RESOURCES" list below. If the list is empty, tell the user to dial 211 for local shelter info, and do not display resources.

    ${localDataString}

    You MUST respond with ONLY a valid JSON object in the exact following format. Do not include markdown blocks or any other text.
    {
      "reply": "Your empathetic and informative response to the user.",
      "steps": ["Step 1 string", "Step 2 string"],
      "resources": [{"name": "Resource Name", "phone": "Phone Number", "url": "URL"}],
      "stage": "The current stage of their housing situation (e.g., 'At Risk', 'Eviction Notice', 'Court')"
    }
    `;

    // Map the conversation history into the format Groq API expects
    const messages = [
        { role: "system", content: systemInstruction },
        ...conv.map(msg => ({ role: msg.role === 'bot' ? 'assistant' : 'user', content: msg.content })),
        { role: "user", content: text }
    ];

    try {
        const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${API_KEY}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                model: MODEL_NAME,
                messages: messages,
                temperature: 0.3,
                response_format: { type: "json_object" } // Force JSON output if supported by model
            })
        });

        const jsonRes = await response.json();
        
        if (jsonRes.error) {
            console.error('API Error:', jsonRes.error);
            return null;
        }

        let aiOutput = jsonRes.choices[0].message.content;
        
        // Clean up markdown formatting if the model wrapped the JSON in markdown blocks
        aiOutput = aiOutput.replace(/```json/g, '').replace(/```/g, '').trim();
        
        return JSON.parse(aiOutput);

    } catch (error) {
        console.error("AI Generation Error:", error);
        return null;
    }
}

async function handleSendMessage(text) {
    if (!text || busy) return;
    busy = true;
    sndBtn.disabled = true;

    hideChips();

    // ADD USER TEXT TO DISPLAY
    appendMessage("user", text);
    
    // SHOW LOADING
    showTypingIndicator();

    try {
        // CALL GROQ API
        const data = await callAI(text);
        removeTypingIndicator();

        if (data && data.reply) {
            // Push to history after successful reply
            conv.push({ role: "user", content: text });
            
            appendMessage("bot", data.reply);
            conv.push({ role: "bot", content: data.reply });
            speak(data.reply); 

            if (data.steps && Array.isArray(data.steps)) updateStepsPanel(data.steps);
            if (data.resources && Array.isArray(data.resources)) updateResourcesPanel(data.resources);
            if (data.stage) stage = data.stage;
        } else {
            appendMessage("err", "Sorry, I am having trouble connecting to my AI brain right now.");
        }

    } catch (error) {
        removeTypingIndicator();
        console.error("Execution failed:", error);
        appendMessage("err", "A connection error occurred while contacting the AI service.");
    } finally {
        busy = false;
        sndBtn.disabled = false;
    }
}

function appendMessage(sender, text) {
    const messageDiv = document.createElement('div');
    messageDiv.classList.add('msg', sender);
    messageDiv.innerHTML = `<div class="mc">${text}</div>`;
    chatMessages.appendChild(messageDiv);
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

function showTypingIndicator() {
    const indicatorDiv = document.createElement('div');
    indicatorDiv.id = 'typing';
    indicatorDiv.classList.add('msg', 'bot');
    indicatorDiv.innerHTML = `
        <div class="mc" style="padding: 10px 15px;">
            <div class="ti"><span></span><span></span><span></span></div>
        </div>`;
    chatMessages.appendChild(indicatorDiv);
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

function removeTypingIndicator() {
    const container = document.getElementById('typing');
    if (container) container.remove();
}

function hideChips() {
    if(!chipsGone) {
        quickChips.style.display = 'none';
        chipsGone = true;
    }
}

// 5. INPUT, CHIPS & PERIPHERAL LISTENERS

chatForm.addEventListener('submit', function(e) {
    e.preventDefault();
    const text = userInput.value.trim();
    if (text) {
        userInput.value = '';
        handleSendMessage(text);
    }
});

quickChips.addEventListener('click', function(e) {
    const chip = e.target.closest('.chip');
    if (chip) {
        const msg = chip.getAttribute('data-msg');
        if (msg) {
            handleSendMessage(msg);
        }
    }
});

if (micBtn) {
    let recognition;
    if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
        const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        recognition = new SpeechRecognition();
        recognition.continuous = false;
        recognition.interimResults = false;
        recognition.lang = 'en-US';

        recognition.onstart = () => {
            micBtn.classList.add('on');
            micNote.textContent = 'Listening...';
        };

        recognition.onend = () => {
            micBtn.classList.remove('on');
            micNote.textContent = '';
        };

        recognition.onresult = (event) => {
            const transcript = event.results[0][0].transcript;
            userInput.value = transcript;
        };

        recognition.onerror = (event) => {
            console.error("Speech Recognition Error:", event.error);
            micBtn.classList.remove('on');
            micNote.textContent = 'Error occurred in recognition.';
        };
    } else {
        micBtn.disabled = true;
        micNote.textContent = 'Voice not supported — type below.';
    }

    micBtn.addEventListener('click', () => {
        if (recognition && !busy) {
            try {
                recognition.start();
            } catch (ex) {
                recognition.stop();
            }
        }
    });
}

function speak(text) {
    if (muted || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    let cleanText = text.replace(/<[^>]*>?/gm, '');
    const u = new SpeechSynthesisUtterance(cleanText);
    u.rate = 0.97;
    window.speechSynthesis.speak(u);
}

muteBtn.addEventListener('click', function() {
    muted = !muted;
    muteBtn.classList.toggle('on', muted);
    muteIco.className = muted ? 'fa-solid fa-volume-xmark' : 'fa-solid fa-volume-high';
    if(muted && window.speechSynthesis) window.speechSynthesis.cancel();
});

// 6. UTILITY (PANELS, COPY, CLEANUP)

function updateStepsPanel(newSteps) {
    steps = newSteps;
    if (stepsEl) {
        stepsEl.innerHTML = '';
        if (steps.length === 0) {
            stepsEl.innerHTML = '<p class="ph">Talk to Nestor — steps appear here.</p>';
            return;
        }
        steps.forEach((s, i) => {
            const p = document.createElement('p');
            p.className = 'step-item';
            p.textContent = `${i + 1}. ${s}`;
            stepsEl.appendChild(p);
        });
    }
}

function updateResourcesPanel(newResources) {
    ress = newResources;
    if (resEl) {
        resEl.innerHTML = '';
        if (ress.length === 0) {
            resEl.innerHTML = '<p class="ph">Resources will appear here.</p>';
            return;
        }
        ress.forEach(r => {
            const div = document.createElement('div');
            div.className = 'res-item';
            div.innerHTML = `<strong>${r.name || 'Resource'}</strong><br>
                             ${r.phone ? `${r.phone}` : ''} 
                             ${r.url ? `| <a href="${r.url}" target="_blank">Website</a>` : ''}`;
            resEl.appendChild(div);
        });
    }
}

rstBtn.addEventListener('click', function() {
    conv = []; steps = []; ress = []; stage = 'situation'; done.clear(); busy = false;
    chatMessages.innerHTML = '';
    appendMessage('bot', INIT_MSG);
    
    if (stepsEl) stepsEl.innerHTML = '<p class="ph">Talk to Nestor — steps appear here.</p>';
    if (resEl) resEl.innerHTML = '<p class="ph">Resources will appear here.</p>';
    
    quickChips.style.display = 'flex';
    chipsGone = false;
    
    if (window.speechSynthesis) window.speechSynthesis.cancel();
});

cpyBtn.addEventListener('click', function() {
    let lines = ['--- Action Plan ---', 'Next Steps:'];
    steps.forEach((s, i) => lines.push(`${i + 1}. ${s}`));
    lines.push('', 'Resources:');
    ress.forEach(r => lines.push(`- ${r.name} | ${r.phone || ''} ${r.url ? `| ${r.url}` : ''}`));
    
    const out = lines.join('\n');
    if(navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(out).then(() => {
            cpyBtn.innerHTML = '<i class="fa-solid fa-check"></i> Copied!';
            setTimeout(() => { cpyBtn.innerHTML = '<i class="fa-solid fa-copy"></i> Copy steps & resources'; }, 1800);
        }).catch(() => alert(out));
    } else {
        alert(out);
    }
});

// INITIALIZE APP
initCountries();

// ---------- Theme system ----------
const themes = {
    default: {
        "--bg" : "#051a1f",
        "--surf":"#1e373b",
        "--chat":"#051f1f",
        "--acc":"#3AB795",
        "--acc2":"#106d49",
        "--txt":"#EDEAD0",
        "--dim":"#94a3b8",
        "--bot":"#335551",
        "--usr":"#106d49",
        "--bdr":"#335555",
        "--boxbg": "#0f172a73",
        "--red":"#ef4444",
        "--crisis": "#7f1d1d",
        "--crisistxt": "#fad1d1",
        "--amb":"#f3a73d",
        "--stepbg": "#ffffff0a",
        "--msgerr": "#ef444426",
        "--mdgbrd": "#ef44444d",
        "--chipbg":"#3ab7951a",
        "--chipbrd": "#3ab79533",
        "--chiphvr": "#3ab7953a"
    },

    midnight: {
        "--bg" : "#05071f",
        "--surf":"#1e203b",
        "--chat":"#05091f",
        "--acc":"#3E6990",
        "--acc2":"#154775",
        "--txt":"#EDEAD0",
        "--dim":"#94a3b8",
        "--bot":"#43586b",
        "--usr":"#154775",
        "--bdr":"#334255",
        "--boxbg": "#0f172a73",
        "--red":"#ef4444",
        "--crisis": "#7f1d1d",
        "--crisistxt": "#fad1d1",
        "--amb":"#444a80",
        "--stepbg": "#ffffff0a",
        "--msgerr": "#ef444426",
        "--mdgbrd": "#ef44444d",
        "--chipbg":"#3a62b71a",
        "--chipbrd": "#473ab733",
        "--chiphvr": "#a7b8f13a"
    },

    forest: {
        "--bg" : "#051f1b",
        "--surf":"#1e3b2b",
        "--chat":"#051f19",
        "--acc":"#548837",
        "--acc2":"#3E5641",
        "--txt":"#EDEAD0",
        "--dim":"#94b8af",
        "--bot":"#1e5835",
        "--usr":"#3E5641",
        "--bdr":"#335545",
        "--boxbg": "#0f172a73",
        "--red":"#ef4444",
        "--crisis": "#7f1d1d",
        "--crisistxt": "#fad1d1",
        "--amb":"#f3a73d",
        "--stepbg": "#ffffff0a",
        "--msgerr": "#ef444426",
        "--mdgbrd": "#ef44444d",
        "--chipbg":"#3ab76e1a",
        "--chipbrd": "#3ab77233",
        "--chiphvr": "#97ddaf3a"
    },

    bubblegum: {
        "--bg" : "#466b9e",
        "--surf":"#2f4a74",
        "--chat":"#1f0519",
        "--acc":"#fd74b8",
        "--acc2":"#ec3791",
        "--txt":"#F1FAEE",
        "--dim":"#b9c5d6",
        "--bot":"#234463",
        "--usr":"#ec3791",
        "--bdr":"#334255",
        "--boxbg": "#0f1a2a73",
        "--red":"#ef4444",
        "--crisis": "#a80054",
        "--crisistxt": "#ffcbeb",
        "--amb":"#444a80",
        "--stepbg": "#ffffff0a",
        "--msgerr": "#ef44a826",
        "--mdgbrd": "#ef44864d",
        "--chipbg":"#b73a834d",
        "--chipbrd": "#750c4d48",
        "--chiphvr": "#1c3f7752"
    },

    warm: {
        "--bg" : "#502105",
        "--surf":"#42180c",
        "--chat":"#f7f4eb",
        "--acc":"#E28413",
        "--acc2":"#c77a1b",
        "--txt":"#ebe8e8",
        "--dim":"#f7f2e4",
        "--bot":"#c77a1b",
        "--usr":"#2a0f2373",
        "--bdr":"#311e1a",
        "--boxbg": "#2a0f1d73",
        "--red":"#ef4444",
        "--crisis": "#5a0417",
        "--crisistxt": "#fad1d1",
        "--amb":"#f3a73d",
        "--stepbg": "#ffffff0a",
        "--msgerr": "#ef444426",
        "--mdgbrd": "#ef44444d",
        "--chipbg":"#b7853a1a",
        "--chipbrd": "#b7723a33",
        "--chiphvr": "#e4aa2f3a"
    }
};

function applyTheme(themeName) {
    const theme = themes[themeName];
    if (!theme) return;

    Object.keys(theme).forEach(variable => {
        document.documentElement.style.setProperty(variable, theme[variable]);
    });
}

const themeSelector = document.getElementById("themeSelector");

if (themeSelector) {
    themeSelector.addEventListener("change", function () {
        const selectedTheme = this.value;
        applyTheme(selectedTheme);
        localStorage.setItem("selectedTheme", selectedTheme);
    });
}

document.addEventListener("DOMContentLoaded", () => {
    const savedTheme = localStorage.getItem("selectedTheme");

    if (savedTheme && themes[savedTheme]) {
        applyTheme(savedTheme);
        if (themeSelector) {
            themeSelector.value = savedTheme;
        }
    }
})