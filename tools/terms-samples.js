// Spoken sentences for tools/terms-try.js: what someone says, and the developer's word that should come out.
// Written before the library in src/main/terms.json was made and never used to make it, so they show how it does on
// new sentences. When a sentence fails, improve the library in general; do not add the sentence's own words to it.
//   [what kind, what is said, the word that should be found (as the library may spell it)]
const FIND = [
  // games
  ["game", "when you fall in a hole you should come back at the last flag you touched, not at the start of the level", /checkpoint|respawn/i],
  ["game", "the enemies should walk back and forth on their platform until they see you", /patrol/i],
  ["game", "make the bad guys find their way around the walls to get to me", /path ?finding|navmesh|navigation mesh/i],
  ["game", "I want each level to be made by the computer, different every time you play", /procedural/i],
  ["game", "show the life of the boss in a big bar on top of the screen", /health bar|\bhud\b|life bar|boss bar/i],
  ["game", "when he dies the enemy should drop random stuff, sometimes something rare", /loot|drop (rate|table)/i],
  ["game", "if you hold the jump button longer he should jump higher", /variable[- ](jump|height)|jump height/i],
  ["game", "add little bits flying everywhere when a box breaks", /particle|debris/i],
  ["game", "the camera should follow the player softly, not stick to him", /smooth|lerp|damping|camera (follow|lag)|interpolat/i],
  ["game", "the bullets go through the wall when they're too fast", /tunnel+ing|continuous collision|\bccd\b|raycast|hitscan/i],
  ["game", "I want the zone that hurts to be smaller than the picture of the enemy", /hit ?box|hurt ?box|collision (shape|box)|collider/i],
  ["game", "when you hit many times fast without missing it should count up and give more points", /combo|multiplier/i],
  ["game", "the enemies should get harder and harder the longer you play", /difficulty (curve|scaling|ramp)|scaling|progression/i],
  ["game", "let me jump one more time while I'm in the air", /double jump|air jump/i],
  ["game", "reuse the same bullets instead of making new ones all the time because it gets slow", /object pool|pooling/i],
  // motion
  ["motion", "the number should roll up from zero until it gets to the total", /count[- ]?up|number ticker|odometer|rolling number/i],
  ["motion", "when I click the picture it should grow from where it is and become the big page", /shared[- ]element|container transform|hero (animation|transition)|view transition/i],
  ["motion", "the button should go down a little when I press it so I feel it", /press|tap feedback|active state|pressed/i],
  ["motion", "the text should write itself letter by letter", /typewriter/i],
  ["motion", "the logos should keep passing from right to left without ever stopping", /marquee|ticker/i],
  ["motion", "it starts too brutal, it should start slow, go fast, and slow down at the end", /ease[- ]in[- ]out|easing/i],
  ["motion", "when it arrives it should go a bit too far and then come back to its place", /overshoot|spring|bounc/i],
  ["motion", "stuff should appear when I get to it while going down the page", /scroll[- ]?(reveal|triggered|driven)|reveal/i],
  ["motion", "when the password is wrong the box should move left and right fast", /shake|wiggle/i],
  ["motion", "the dot should get bigger and smaller slowly all the time so people notice it", /puls(e|ing)|breath/i],
  // interface
  ["ui", "I want the menu at the top to stay there when I go down the page", /sticky|fixed (header|position)/i],
  ["ui", "when there's nothing in the list yet show a nice message and a button to add the first one", /empty state/i],
  ["ui", "the list should load more by itself when I get to the bottom", /infinite scroll|lazy/i],
  ["ui", "a little text should come up when I leave the mouse on the icon to say what it does", /tool ?tip/i],
  ["ui", "let me pick many at the same time and delete them all in one go", /bulk|multi[- ]?select|batch/i],
  ["ui", "I want those three little lines on the phone that open the menu", /hamburger/i],
  ["ui", "the pictures of different heights should fit together like bricks", /masonry/i],
  ["ui", "at the top show where I am, like home then shop then shoes, and I can click each", /breadcrumb/i],
  ["ui", "when the title is too long cut it and put three dots", /truncat|ellipsis/i],
  ["ui", "the panel should slide in from the right side with the details", /drawer|side ?sheet|slide[- ]?over|side panel/i],
  ["ui", "show the steps on top, one two three, so people know how far they are in the form", /stepper|progress (indicator|tracker)|multi[- ]step|wizard/i],
  ["ui", "round on or off button like on the iphone settings", /toggle|switch/i],
  ["ui", "let me drag the files from my computer and let them go on the page", /drop ?zone|drag[- ]and[- ]drop|file (drop|upload)/i],
  ["ui", "put a small red dot with the number of messages on the bell", /badge/i],
  // code
  ["code", "it searches at every letter I type, it should wait until I stop typing", /debounc/i],
  ["code", "show the like right away and don't wait for the server, and take it back if it fails", /optimistic/i],
  ["code", "keep the answer somewhere so we don't ask the server again for the same thing", /cach(e|ing)|memoi[sz]/i],
  ["code", "it should try again by itself a few times when the internet fails", /retry|back ?off/i],
  ["code", "people should still be able to use it when there is no internet", /offline|service worker|\bpwa\b|progressive web app/i],
  ["code", "the page should change by itself when someone else writes something, without reloading", /real[- ]?time|web ?socket|live update|server[- ]sent|subscription|polling/i],
  ["code", "don't let one person send a thousand requests in a minute", /rate[- ]limit|throttl/i],
  ["code", "only load the pictures when they are about to be on the screen", /lazy[- ]?load/i],
  ["code", "when we push it should run the tests and put it online by itself", /\bci\b|ci\/cd|continuous (integration|deployment|delivery)|pipeline/i],
  ["code", "the same code is copied in five places, put it in one place", /refactor|\bdry\b|dupl|extract|don.t repeat/i],
  ["code", "two people saved at the same time and one of them lost everything", /race condition|concurren|optimistic lock|conflict|lost update/i],
  ["code", "I want to turn the new thing on only for some people first", /feature (flag|toggle)|canary|gradual rollout|staged rollout/i],
  ["code", "the app gets slower and slower and eats all the memory when it stays open", /memory leak/i],
  ["code", "someone typed code in the comment box and it ran on the page", /\bxss\b|cross-site scripting|sanitiz/i],
  // French
  ["french", "quand on saute sur un ennemi l'image doit trembler un petit peu", /screen ?shake|camera ?shake/i],
  ["french", "je veux que le fond bouge moins vite que le personnage quand il avance", /parallax/i],
  ["french", "un petit message en bas qui dit que c'est enregistré et qui part tout seul", /toast|snackbar/i],
  ["french", "pendant que ça charge mets des formes grises à la place du texte et des images", /skeleton/i],
  ["french", "les cartes doivent arriver l'une après l'autre avec un petit décalage", /stagger/i],
  ["french", "il faut attendre cinq secondes avant de pouvoir relancer le sort", /cooldown/i],
]

// Plain requests. Nothing here needs a special word: the one named must not turn up.
const LEAVE = [
  ["make the title bigger and put it in the middle", /modal|hero|marquee|display type/i],
  ["change the color of the button to green", /ghost|\bcta\b|primary button|accent/i],
  ["the box on the left is too close to the text", /sidebar|drawer|modal|panel|gutter|callout/i],
  ["when the player walks off the edge he should fall faster", /coyote/i],
  ["add a page with our address and phone number", /footer|landing|modal/i],
  ["the music is too loud in the second level", /ducking|normaliz|audio bus/i],
  ["write me a small text that explains what the app does", /tool ?tip|onboarding|microcopy|hero/i],
  ["delete the old pictures in the folder", /garbage|purge|cache|soft delete/i],
  ["the enemy should be red not blue", /palette swap|tint|hue/i],
  ["no not that one, the one before, and keep the rest", /undo|rollback|revert|version control/i],
  ["what does the second file do", /module|entry point|middleware/i],
  ["add my name at the bottom of the page", /footer credit|watermark|byline/i],
]

module.exports = { FIND, LEAVE }
