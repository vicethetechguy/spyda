# VoiceStudio narration for Spyda Video Editor

Spyda calls a separate [VoiceStudio server](https://github.com/debpalash/VoiceStudio) from its signed-in video API. No upstream source, model weights or speaker recordings are bundled. The server must be reachable from the API runtime. A hosted deployment cannot reach a developer laptop via localhost.

## Prepare the speakers

Use VoiceStudio Voice Design with a model and voices cleared for your intended commercial use. Keep records of permissions and model revisions. Review [the inventory](https://github.com/debpalash/VoiceStudio/blob/main/docs/licensing/model-inventory.md) and the upstream model terms. Do not publish the whole server library.

Use these original casting briefs for the eight slots in src/core/video-voices.ts. Save and audition each actual voice before enabling its slot. The names below are Spyda labels, not downloadable models or upstream voice IDs.

| Slot | Voice design brief |
| --- | --- |
| amara | Warm Nigerian English, adult feminine mid register. Speak as if introducing a trusted local business to a friend. Gentle smile, natural breaths, no sales pitch. |
| kola | Nigerian English, mature masculine low register. Documentary delivery with grounded resonance and measured pauses between ideas. Keep consonants clear. |
| iris | British English, soft feminine alto. Understated, relaxed luxury ad pacing. Light breath, clear final words, no whisper. |
| arthur | British English, adult masculine mid register. Friendly expert explaining one step at a time. Crisp diction, stable volume, precise numbers. |
| jade | American English, bright young adult feminine voice. Quick social intro, lively pitch variation, slow down for the closing line. |
| west | American English, resonant masculine baritone. Cinematic buildup, controlled low end, space after short sentences, no growl. |
| lea | French, feminine medium register. Warm conversational delivery for lifestyle pieces with gentle phrase transitions. |
| malik | French, masculine medium register. Upbeat promotional delivery with rhythmic phrasing and distinct numbers. |

## Connect

Configure the following **server-only** variables. Never use a VITE_ prefix. Use an authenticated HTTPS endpoint in production. For local development the base URL can be http://127.0.0.1:3900. Use the server origin without /v1. Set VOICESTUDIO_API_KEY to the key accepted by the speech server. VOICESTUDIO_VOICES is a JSON object mapping each approved slot to its tested model and voice identifiers. Example with one placeholder to replace before enabling:

```dotenv
VOICESTUDIO_URL=https://voice.example.com
VOICESTUDIO_API_KEY=replace-with-server-secret
VOICESTUDIO_VOICES={"amara":{"model":"tts-1","voice":"replace-with-approved-voice-id"}}
```

Check the authenticated GET /v1/audio/voices endpoint and test each pair with POST /v1/audio/speech using model, voice, input and response_format set to mp3. Confirm different speakers really sound distinct. Some engines may treat aliases as the default voice. Spyda expects an MP3 under 2,800,001 bytes within 90 seconds. Check the hosting function timeout. See [authentication](https://github.com/debpalash/VoiceStudio/blob/main/docs/api-auth.md).

After restarting the API, open Video Editor → Sound → Voices. Generate a short line, listen, add at a nonzero playhead and export. Check AI Director with the same speaker and original audio. Standalone generation uses video-assist billing, including its free-period limit. Replaying and placing the result do not regenerate speech. AI Director uses its existing video-cut fee. Remove a profile from the mapping to disable it. Existing audio clips, manual recording, repair and file import remain available without the server.
