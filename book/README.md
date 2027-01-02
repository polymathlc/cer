# The Polymath Science Book (polymathlc.com.sg/book)

A book of notes, small apps and videos that turns its pages under a finger.
No build step, no sign-in, no server. Nothing is collected: the only thing kept
on the device is the page the reader was on.

| File | What it does |
| --- | --- |
| `flip.js` | Turns the paper. Knows nothing about what is printed on it. |
| `reader.js` | Binds the topics into one book: covers, contents, page numbers, the bar, your place, printing. |
| `topics.js` | The list of topics, in order. |
| `topics/<name>/` | One topic: its pages, its small apps, its styles, its pictures and film. |
| `film.js` | A video on a page, for any topic. Nothing is fetched until play is pressed. |
| `book.css` | The look of the book and of an ordinary page. |

## Add a topic

1. Make `topics/<name>/<name>.js` and export one object:

   ```js
   export const magnets = {
     id: 'magnets', title: 'Magnets', level: 'P3 Science',
     cover: new URL('media/cover.jpg', import.meta.url).href,
     pages: [
       { id: 'start', kind: 'notes', title: 'What a magnet does', html: `<h2>…</h2><p>…</p>` },
       { id: 'try-it', kind: 'app', title: 'Find the poles', html: `<h2>…</h2><div class="play grow" data-hold id="poles"></div>`,
         mount: element => poles(element.querySelector('#poles')) }
     ]
   };
   ```

2. Add it to `topics.js`, and add its stylesheet to `index.html` if it has one.
3. Run the checks below. That is all: contents, page numbers and the turning follow by themselves.

### Rules for a page

- **Keep an even number of pages in a topic**, so that the next one also starts on a left-hand page. Notes on the left, the app that goes with them on the right.
- **A page never scrolls.** Keep it short enough for an iPhone SE (375 × 553). `.grow` takes the room that is left over: give it to the picture or the app.
- **Anything a finger drags or taps inside a page goes in `data-hold`** (`.play` panels have it). A page never turns from there. Buttons, sliders, links and videos are safe by themselves.
- Sizes in `em`. One em follows the size of the page.
- `kind` is `notes`, `app` or `video`. `toc: false` leaves a page off the printed contents; `bare: true` is a page that is all picture.
- `mount(element)` may return `{ show, hide, pause, destroy }`. Stop timers in `hide` and `destroy`: pages far from the reader are taken down.
- Warm red means "gains heat", blue means "loses heat".
- Write in Polymath's own words. Never copy from `interactive-textbook/`, which is a published textbook.

### A film

Put a 720p H.264 file with its index at the front in the topic's `media/`, and call `film(frame, { source, poster, title, length, moments, list })`. The water film was made with:

```
ffmpeg -i full.mp4 -vf "hqdn3d=2:2:8:8,scale=1280:-2" -c:v libx264 -preset slow -b:v 720k -maxrate 1500k -bufsize 4000k -pix_fmt yuv420p -c:a aac -b:a 96k -movflags +faststart water.mp4   (two passes)
```

## Releasing

Every address inside the book carries the same `?v=`, so a phone never mixes two versions. Change it everywhere at once:
`grep -rl 'v=1.0.0' book | xargs sed -i 's/v=1\.0\.0/v=1.0.1/g'`, and `VERSION` in `reader.js`. The test checks that they agree.

## Checks

```
node --test tools/book-tests.mjs
PW=… node tools/book-browser.mjs        # BROWSERS=chromium,webkit  SCREENS=iPhone,laptop  BOOK_SCREENSHOTS=dir
```
