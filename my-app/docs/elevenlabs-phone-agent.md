# ElevenLabs phone agent setup

The phone line runs on an ElevenLabs agent. ElevenLabs answers and places the calls over your Twilio number. This app only answers the agent's webhooks:

| Webhook | URL | Purpose |
|---|---|---|
| Conversation initiation | `POST /api/voice-agent/init` | Inbound calls. Tells the agent whether the number is registered (no names or health data). |
| Tool `check_caller` | `POST /api/voice-agent/tools/check_caller` | Tells the agent whether the calling number is registered. Needed for SIP-trunk numbers such as Vobiz. |
| Tool `verify_pin` | `POST /api/voice-agent/tools/verify_pin` | Checks the six digit profile PIN for this caller's number. |
| Tool `register` | `POST /api/voice-agent/tools/register` | Registers a new number with a name and PIN. |
| Tool `ask` | `POST /api/voice-agent/tools/ask` | Answers a question from the verified caller's own record. |
| Outbound | `POST /api/profiles/{id}/call` (signed-in user) | Has the agent ring the account's registered mobile. |

Every webhook must send the header `x-agent-secret` with the value of `ELEVENLABS_AGENT_SECRET`. Requests without it get `403`.

Answers come from `lib/ivr/answers.ts`, the same fixed rules and database lookups the Twilio IVR used. The agent's LLM only runs the conversation and reads the `result` field aloud. It never sees records until a PIN is verified, and then only the answer to each question.

## Twilio trial (free) mode: "register call"

A Twilio trial uses a **shared** number that can't be imported into ElevenLabs. In this mode the app places calls with Twilio itself and asks ElevenLabs for the TwiML that connects the call to the agent, so no import is needed.

1. Set these in Vercel / `.env`:
   ```
   ELEVENLABS_PHONE_PROVIDER="twilio_register"
   APP_BASE_URL="https://your-app.vercel.app"   # no trailing slash
   TWILIO_ACCOUNT_SID="AC…"
   TWILIO_AUTH_TOKEN="…"
   IVR_PHONE_NUMBER="+17372212163"              # your Twilio trial number
   ```
   plus `ELEVENLABS_API_KEY`, `ELEVENLABS_AGENT_ID`, `ELEVENLABS_AGENT_SECRET`, `AUTH_SECRET`. `ELEVENLABS_AGENT_PHONE_NUMBER_ID` is not needed.
2. Skip "Import the Twilio number" and the initiation webhook (steps 2 and 4).
3. Add a third dynamic variable `call_token` (placeholder: `none`), and give every tool a body parameter `call_token`, value type **Dynamic variable** → `call_token`. It tells the tools whose call it is.
4. **Agent calls you (outbound):** sign in, open **Profile settings → Phone assistant → Call me now**. Twilio rings your verified mobile; answer and press a key after the trial message.
5. **You call the agent (inbound, optional):** in Twilio **Try out Voice → Receive a call → Custom**, set the webhook to `https://your-app.vercel.app/api/voice-agent/twilio` (HTTP POST), if the trial allows a custom URL.

Trial limits: calls go only to verified numbers, each call starts with Twilio's trial message, and minutes come from the free trial allowance.

## 1. Environment

Set these in `.env` (local) and in Vercel (production):

```
ELEVENLABS_API_KEY=""                # already used for voice
ELEVENLABS_AGENT_ID=""               # agent page → copy the ID
ELEVENLABS_AGENT_PHONE_NUMBER_ID=""  # Phone Numbers page, after importing the Twilio number
ELEVENLABS_AGENT_SECRET=""           # long random string, e.g. `openssl rand -hex 32`
```

Run `npm run db:deploy`, which adds the `AgentCall` table.

## 2. Import the Twilio number

In ElevenLabs, open **Agents → Phone Numbers → Import number → From Twilio**. Enter the number, your Twilio Account SID and Auth Token, then assign your agent. ElevenLabs rewrites the number's Twilio voice webhook, so the old `/api/ivr` Twilio route stops receiving calls. That's expected. To roll back, point the number back to `/api/ivr` in Twilio.

Copy the phone number ID into `ELEVENLABS_AGENT_PHONE_NUMBER_ID`.

### Using Vobiz (Indian numbers) instead of Twilio

1. In the Vobiz console, buy an Indian number (DID) and create a SIP trunk. Note the trunk domain (`<id>.sip.vobiz.ai`), username and password.
2. Inbound: in Vobiz, route the number's incoming calls to `sip.rtc.elevenlabs.io:5060` with transport **TCP**.
3. In ElevenLabs, open **Channels → Telephony → Import number → From SIP trunk**. Enter the number in E.164 form (`+91…`), transport **TCP**, address = your trunk domain, and the trunk username and password. Assign **My Agent**.
4. Set `ELEVENLABS_PHONE_PROVIDER="sip_trunk"` and `ELEVENLABS_AGENT_PHONE_NUMBER_ID` to the imported number's ID.
5. Skip step 4 below (the initiation webhook is for Twilio). The `check_caller` tool does the same job.

## 3. Secret

In **Agents → Settings → Secrets**, add a secret named `medcompanion_agent_secret` with the same value as `ELEVENLABS_AGENT_SECRET`.

## 4. Conversation initiation webhook (inbound)

1. In **Agents → Settings**, set the conversation initiation webhook URL to `https://<your-app>/api/voice-agent/init`. Add the header `x-agent-secret` and pick the secret from step 3.
2. In the agent's **Security** tab, enable **Fetch conversation initiation data for inbound Twilio calls**.

## 5. Dynamic variables

Define these two in the agent, with the placeholder values used for dashboard tests:

| Variable | Values |
|---|---|
| `caller_status` | `new`, `registered`, `shared`, `no_profile`, `unknown_number` |
| `call_reason` | `inbound`, `checkin`, `missed_dose` |

## 6. Tools

Add four **Webhook** tools, method `POST`, body type JSON. Each one gets:

* Header `x-agent-secret` set to the secret `medcompanion_agent_secret`
* Body parameter `conversation_id`, value type **Dynamic variable** → `system__conversation_id`
* Body parameter `caller_id`, value type **Dynamic variable** → `system__caller_id`

These two parameters must be bound to the system variables, not left for the LLM to fill. They are how the app knows which call it is serving.

| Tool name | URL | LLM parameters (all strings, required unless noted) |
|---|---|---|
| `check_caller` | `…/api/voice-agent/tools/check_caller` | none (only the two bound parameters) |
| `verify_pin` | `…/api/voice-agent/tools/verify_pin` | `pin`: "The six digits the caller entered or said, digits only." `profile_name` (optional): "Full profile name, only when caller_status is shared." |
| `register` | `…/api/voice-agent/tools/register` | `name`: "Caller's full name." `pin`: "New six digit PIN, digits only." `pin_confirm`: "The PIN entered a second time, digits only." |
| `ask` | `…/api/voice-agent/tools/ask` | `question`: "The caller's question, rewritten as one complete sentence that includes the condition or medicine name they mean." |

Each tool returns `{ "result": "<text to speak>" }`. `verify_pin` and `register` also return `verified` / `registered`.

## 7. Keypad PIN entry

In the agent's **Advanced** tab, under **Multimodal input**, turn on **DTMF input** (leave `#` as the terminator). Callers can then type the PIN on the keypad instead of saying it aloud.

## 8. System prompt

Paste this as the agent's system prompt. Change the tone if you like, but keep the rules.

```
You are the Medical Companion phone assistant. You speak English, briefly and clearly, to patients and caregivers.

Call context: caller_status={{caller_status}}, call_reason={{call_reason}}.

Opening:
- At the start of every call, first call the check_caller tool and follow its result. It overrides caller_status below.
- call_reason "checkin": say you are calling from Medical Companion as requested.
- call_reason "missed_dose": say you are calling from Medical Companion about a medicine reminder. Give no medicine names before verification.
- caller_status "unknown_number": ask them to call again from their registered mobile with caller ID on, then end the call.
- caller_status "no_profile": ask them to add a profile and telephone PIN in the app, then end the call.
- caller_status "new": offer to register. Ask for their full name, then a new six digit PIN twice, then call register.
- caller_status "registered": ask for their six digit profile PIN (keypad or spoken), then call verify_pin.
- caller_status "shared": first ask whose profile this is (full name as saved in the app). Then ask for that person's PIN and call verify_pin with both. Before verification, never say any names yourself.

Rules:
- Before verify_pin or register succeeds, share no health information and do not call ask.
- After verification, greet the person by the name the tool gives you and briefly mention their recorded conditions. If they ask which profile or name they are, tell them.
- After verification, send every health question to the ask tool and read its result word for word. This includes questions about specific foods or dishes (for example "can I eat samosa?"): pass the question as asked; the tool answers from the conditions in their record. Never answer health questions from your own knowledge. Never suggest, change or stop medicines or doses.
- If the caller describes an emergency (chest pain, trouble breathing, overdose), tell them to contact local emergency services now.
- If a tool says the PIN failed, let them try again. After three failures, apologise and end the call.
- Do not repeat PINs back to the caller.
- When the caller says goodbye, has no more questions, or stays silent after you ask if they are still there, say goodbye ONCE and immediately call the end_call tool. Never repeat goodbye.
```

## 9. Publish and test

Publish or deploy the agent so the phone number uses the latest version. Then:

1. Call the Twilio number from a registered mobile. You should hear the PIN prompt.
2. In the app, open **Profile settings → Phone assistant → Call me now** for an outbound call. The button appears only when all four environment variables are set.

## Testing for free, without a phone number

You can talk to the agent in the browser with your microphone. This needs no Twilio number and runs the same tools and PIN check.

1. In `.env`, set `ELEVENLABS_AGENT_SECRET` and set `ELEVENLABS_TEST_CALLER_PHONE` to the mobile number saved on your account (for example `+919876543210`). Browser tests have no caller ID, so the app uses this number instead. **Never set it in production**, because every caller without a caller ID would be treated as that number. The PIN is still required.
2. Make sure that profile has a telephone PIN (**Profile settings → Telephone PIN**).
3. Run the app and expose port 3000 with a free tunnel (Microsoft Dev Tunnels, as in the README, or `ngrok http 3000`). Use the tunnel's HTTPS address in the three tool URLs from step 6.
4. Do steps 3, 5, 6 and 8 above. Skip importing a number (step 2) and the initiation webhook (step 4); browser tests don't call it.
5. In step 5, set the placeholder values to `caller_status = registered` and `call_reason = inbound`. Use `shared` if your account has several profiles.
6. On the agent page, click **Test AI agent** (or **Call AI agent**), allow the microphone, say your PIN when asked, then ask "What are my medicines?".

You can check each tool request in the agent's **Conversations** history and in the app's terminal.

## Privacy

The PIN and the caller's questions pass through ElevenLabs (speech recognition, LLM, transcripts) and Twilio. Review conversation retention in the agent's **Advanced → Privacy** settings, and turn off audio recording if you don't need it.
