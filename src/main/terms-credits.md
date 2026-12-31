# Where the words in terms.json come from

The library was put together by `tools/terms-build.js` on 31 December 2026. A model chose which words belong, wrote a short meaning for each in plain words, and wrote the everyday ways of describing it. Nothing is copied whole, but the choice of words, their other names and their meanings build on these sources:

| Source | What was used | Licence |
|---|---|---|
| [gkurt/vocab.design](https://github.com/gkurt/vocab.design) | design and interface terms with their other names | text: CC BY 4.0 |
| [emilkowalski/skills](https://github.com/emilkowalski/skills) | the animation vocabulary and the motion skills | MIT, © 2026 emilkowalski / skills contributors |
| [realhasanshoaib/ui-vocabulary](https://github.com/realhasanshoaib/ui-vocabulary) | interface terms | MIT |
| [MDN Web Docs glossary](https://github.com/mdn/content/tree/main/files/en-us/glossary), by Mozilla contributors | web and coding terms | text: CC BY-SA 2.5 |
| [LLM-Coding/Semantic-Anchors](https://github.com/LLM-Coding/Semantic-Anchors) | software and design terms | Apache 2.0 |
| [Glossary of video game terms](https://en.wikipedia.org/wiki/Glossary_of_video_game_terms), Wikipedia contributors | game terms | CC BY-SA 4.0 |
| [Glossary of computer science](https://en.wikipedia.org/wiki/Glossary_of_computer_science), Wikipedia contributors | coding terms | CC BY-SA 4.0 |
| [EL4CTEO/godot-skills](https://github.com/EL4CTEO/godot-skills) | game terms named in the skills | MIT |
| [CloudAI-X/threejs-skills](https://github.com/CloudAI-X/threejs-skills) | 3D terms named in the skills | MIT |
| [m4bwav/game-juice](https://github.com/m4bwav/game-juice) | game feel terms named in the skills | MIT |

The words with a meaning in `tools/terms-keep.txt` were written for Dev'sword itself.

Because of the CC BY-SA sources, `terms.json` itself (the data, not the app) is available under CC BY-SA 4.0. Keep this file next to it when the app is given to others.
