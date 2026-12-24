# Changelog

Every change is listed here. More → What's new shows customers only what they can use.

## 0.29.0 · 24 Dec 2026

- Claude edit on the website (api/claude.ts): the same edit, repair rounds and monthly limit as on the dev server
- Its private instructions, what it was taught and the month's spending are kept in the project's private Blob store; the instructions are loaded once from a file, in Style, Who edits, Claude
- Each request holds $0.30 of the limit until its real cost is known, so a broken connection is never free
- Without a key or instructions the page says what is missing, and Smart AI edit works as before

## 0.28.1 · 24 Dec 2026

- A video shows only words that are said or typed. Gone from every template: the topic and shot number under the polaroid and on panels, cards and posters, "Key point", "next step", "Learn more", Before / After, vs, REC and its clock, film lettering, the news caption's tag and the background made of the topic's name
- The end button shows once its words are typed in Style, Effects; it no longer says "Follow for more" by itself
- Final check no longer skips titles that contain the video's topic
- tests/nowords.test.ts draws every layout, caption style, effect and look, and fails on a word or number nobody said

## 0.28.0 · 24 Dec 2026

- Final check: a page with a picture of every shot, drawn like the export, and marks for titles that stop mid-phrase, cut-short numbers, text off the edge, captions over titles, text over the face, empty shots, missing B-roll and cuts inside a word. It never blocks an export and sends nothing out
- Final check lists the names and codes that are said; fixing one changes it everywhere
- "100" ",000" from the caption AI is one number again, in captions and graphics
- Claude edit, on this computer only: Style, Who edits, Claude sends the words, their times and matching clip names to Claude (claude-opus-5-6), which names scenes by phrase and word number; the app draws the plan, checks every shot, sends back what is wrong at most twice, and opens the result. A change can be asked for in words and remembered for the template. The key, the brief and the skill packs stay on the server side; a monthly limit stops it (claudeserver.ts, claudeplan.ts, claudeedit.ts). The website has no route for it yet and keeps the steps by hand
- Core rules for every generated edit (rules.ts), which no template switches off: no text on the face, the whole head in the picture, captions at one height above the apps' buttons, shots that change on a pause or a clause, and a closer framing at every pause cut so none shows as a jump
- Template recipes (recipes.ts, skins.ts): Crimson Glass News, Red Spotlight Doc and Paper Arch Select pace and stage a Smart AI edit like the finished videos they came from: the speaker and the graphic in one frame from the first second, the spoken words as type, glass cards, torn paper and stamps. Choose the template again or re-run the AI edit on an older project
- Smart AI edit, every template: a shot whose graphic has landed gives way within about 4.5 seconds, at most two graphics alone in a row, and the speaker has the last line
- B-roll by meaning (meaning.ts): a small model on this computer matches the lines with the library's clip names, at most one clip every 8 seconds and a fifth of the video. Library → B-roll has a switch for using the library in every video. Replaces the match by words
- The speaker's face is found from five moments of the video instead of one
- Final check marks a picture where nothing new comes in for too long
- Read right now: "10 to 15" is one figure, "20 %" keeps its sign, a price belongs to what was said before its comma, "401k" is not an amount
- Charts and messages (talk.ts): figures of one kind become one chart that grows with each figure, a figure he says went up or down draws its line, an arriving message or lead drops in as a notification, and a quoted line is typed as a chat message
- Every spoken word is on screen, in the graphic or the caption, little words too; Final check marks one that is missing
- Claude edit knows charts, falling and rising figures, notifications and chat; a numbered point ("1.") no longer counts as a made-up number
- Final check no longer takes a shirt or a plant for the speaker's face

## 0.27.0 · 24 Dec 2026

- Batch drop: several videos at once, prepared one after another in the background, each saved as its own project in a batch folder
- A batch never removes an older saved video when browser storage is full: it stops and keeps the ready ones
- A video with a silent sound track is refused instead of getting a made-up caption
- The caption AI's code loads with the page, so a page left open through a site update or a lost connection still works

## 0.26.0 · 24 Dec 2026

- Editor and Renders show in the top bar only when there is something in them
- Library: one main bar for All templates, My themes, B-roll and Stock, with the categories at the side
- Editor's Choice opens as rows that slide: Talking head, Cards, Real estate, then the rest
- My themes, Stock and B-roll start with something to pick instead of an empty page
- What's new lists only what a customer can use

## 0.25.3 · 23 Dec 2026

- Smart AI edit no longer reads version numbers as scores: "Opus 5.6 scored 65" shows 65, with the name under it
- Captions keep decimals such as 5.6 together

## 0.25.2 · 23 Dec 2026

- New template, Classic > Full edits: Crimson Glass News

## 0.25.1 · 22 Dec 2026

- Premiere package includes Drive B-roll (it was left out)
- Clips play inside their website, phone or picture window, and stop at their last frame
- Full pages cut in, so the speaker no longer flashes small with black bars

## 0.25.0 · 22 Dec 2026

- Premiere package opens as a real Premiere project: the original video cut at each shot, every layer live on its own track, one bin per kind of file (Premiere 27 or newer; the XML stays for older versions)
- The SRT is in the project, ready to become an editable caption track

## 0.24.2 · 22 Dec 2026

- Captions land on the word: every word was timed one step late, 0.2 s on average and up to 0.9 s (upload an older video again to get the new times)

## 0.24.1 · 22 Dec 2026

- Pause cuts listen to the voice: only real silence is cut, so the start of a word is never clipped (older videos: press Re-run AI edit once)

## 0.24.0 · 22 Dec 2026

- All 240 templates work: the 35 unfinished ones are built, on 18 new layouts
- B-roll plays inside the new windows (website, laptop, filmstrip and more)
- Arabic and other right-to-left text reads from the right
- Premiere package includes the drawn graphics of Smart AI edits
- Login locks for 24 hours after 3 wrong passwords

## 0.23.4 · 22 Dec 2026

- Portrait stock search looks through 200 Pixabay results and keeps the upright ones

## 0.23.3 · 22 Dec 2026

- "Use on shot" now shows the clip on Smart AI edit videos

## 0.23.2 · 22 Dec 2026

- Stock search keeps results for 24 hours and says when no key is set

## 0.23.1 · 22 Dec 2026

- All 205 ready templates are on the website

## 0.23.0 · 22 Dec 2026

- New timeline with video frames, waveform and numbered shots
- Library B-roll scrolling fixed

## 0.22 · 21 Dec 2026

- 57 drawn objects in each look's colours
- Line icons draw themselves in

## 0.21 · 21 Dec 2026

- Colour and placement choices for icons and objects

## 0.20 · 21 Dec 2026

- Trial of Fluent Emoji objects, switched off in 0.21.1

## 0.19 · 21 Dec 2026

- Better pacing: no very short shots, and cuts land on whole sentences

## 0.18 · 21 Dec 2026

- My themes: make, save, share and import looks

## 0.17 · 21 Dec 2026

- Smart AI edit gets its own 16:9 arrangement

## 0.16 · 21 Dec 2026

- Smart AI edit gets its own 4:5 arrangement
- Smarter caption emphasis

## 0.15 · 19 Dec 2026

- Check words finds likely mishearings and fixes captions and graphics together

## 0.14 · 19 Dec 2026

- Smart AI edit gets its own 9:16 arrangement

## 0.13 · 19 Dec 2026

- Smart AI edit uses each look's own layouts

## 0.12 · 19 Dec 2026

- Scenes for problems, results, comparisons and lists

## 0.11 · 19 Dec 2026

- Smart AI edit: reads the script and draws motion graphics for it

## 0.10 · 19 Dec 2026

- Scene plans written for a script
- Ratings and saved templates removed

## 0.9 · 18–19 Dec 2026

- 1:1 format, new layouts and effects, Mixed captions, template categories, Drive folder B-roll, one admin login

## 0.8 · 9 Dec 2026

- Second Reboot preview

## 0.7 · 8 Dec 2026

- First Reboot preview

## 0.6 · 19 Nov 2026

- Plan Doc and Style Trainer
- 0.6.1 (4 Dec) fixed brand spellings in captions

## 0.5 · 18 Nov 2026

- First version in this repo
