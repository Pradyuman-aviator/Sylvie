# Sylvie

A voice assistant for Windows 11 that runs on your own computer. Say “Hey Sylvie, any new jobs?” and she reads them to you. She’s calm, short and a little dry.

She talks to a [Job Agent](https://github.com/Pradyuman-aviator/Job) running on the same computer. She can also do what the app she’s built on does: open apps, scroll, click and type by voice.

## What you need

- Windows 11 on an x64 processor with AVX2, which most from the last ten years have
- [Node.js](https://nodejs.org) 22.13 or newer
- [Ollama](https://ollama.com/download) with one model: `ollama pull qwen3.5:4b`. Without it, job commands and simple commands still work.
- The Job Agent on `http://localhost:3001`, for anything about jobs

## Start

```sh
git clone https://github.com/Pradyuman-aviator/Sylvie.git
cd Sylvie
npm install
npm start
```

The first start downloads Electron, the speech recognition and her voice, together about 450 MB, so it takes some minutes. The last two are checked against known SHA-256 values. A short setup asks for the microphone and a shortcut. Then open **Settings → Job Agent** and sign in once.

There’s no installer yet.

## What you can say

| Say                                                                   | She                                                   |
| --------------------------------------------------------------------- | ----------------------------------------------------- |
| “Hey Sylvie, what’s new today?”                                       | reads the first job, and says if a source failed      |
| “Next”, “previous”, “read number three”                               | moves through the list                                |
| “Why does it fit me?”, “How much does it pay?”, “When does it close?” | tells you what the posting says, or that it’s unknown |
| “Pursue it”, “skip the second one”, “later”, “undo”                   | changes it in the Job Agent                           |
| “Fetch jobs”, “any jobs in Pune?”                                     | reads today’s list, or searches                       |
| “Open the job app”                                                    | opens the Job Agent in your browser                   |
| “What am I pursuing?”                                                 | reads the jobs you picked                             |
| “Find referrals at Razorpay”                                          | starts the search and tells you when it’s done        |
| “Read the message for Asha”, “copy it”                                | reads the draft, or puts it on the clipboard          |
| “Any mail from companies?”, “read it”                                 | reads what waits in the Job Agent                     |
| “What questions are waiting?”                                         | reads them                                            |
| “Find backend internships in Pune”                                    | passes it to the Job Agent’s own search               |
| “Stop”                                                                | goes quiet at once. So does talking over her.         |
| “Stop joking”, “be funny”                                             | switches her humour                                   |

Short ones like “next” and “skip it” work for ten minutes after she read something. Plain rules understand all of these. Only a sentence no rule knows goes to the local model. Job commands and her answers are in English.

[Commands for the desktop](docs/commands.md) still work too.

## What she won’t do

- Send a message, submit an application or solve a CAPTCHA. She drafts and copies, you send. A button whose name she can’t read may slip past this check, so watch the screen when she works in a form.
- Make up a chance, a score, a pay or a deadline.
- Answer in the voice of a real actor.

## Privacy

Speech recognition, her voice and the model run on your computer. Nothing goes to an online AI unless you choose one under **Settings → Your AI**. What the Job Agent answers is never given to an AI by Sylvie.

She doesn’t keep your Job Agent password. She keeps the session, encrypted by Windows, until it ends or you sign out. A finished referral search or job search is the Job Agent’s work, and that may look things up on the web.

## Tests

`npm test` runs them all. The job tests use a made-up Job Agent with made-up people.

## Credits

Sylvie is a modified version of [Opensky](https://github.com/saadkamal/opensky) by Saad Kamal and Opensky contributors, under the [MIT License](LICENSE). Most of the desktop control, the bar, the setup and the settings are their work.

- Speech recognition: [whisper.cpp](https://github.com/ggml-org/whisper.cpp) by the ggml authors with OpenAI’s [Whisper](https://github.com/openai/whisper) model, both MIT
- Her voice: [Pocket TTS](https://github.com/kyutai-labs/pocket-tts) by Kyutai, MIT. The [model](https://huggingface.co/kyutai/pocket-tts) is under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- The voice itself, “Eve”, is speaker p361 of the [VCTK Corpus](https://datashare.ed.ac.uk/handle/10283/3443) by the University of Edinburgh’s CSTR, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Pocket TTS turned the recording into a voice.
