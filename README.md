# Slow-Motion Internet

[![Drops of ink and milk crossing a red and white globe as a page loads](docs/slow-motion-internet.webp)](https://quentin-drucker.github.io/slow-motion-internet/)

**[Play it](https://quentin-drucker.github.io/slow-motion-internet/)**

Load a page and watch every request cross the globe, up to 1,000 times slower than life. Questions leave as drops of
ink, answers come back as drops of milk, and bytes land in a splash. The look comes from early strobe photography: each
flash freezes every drop where it is, so wide gaps mean fast drops.

The page loads are real. Ten were recorded, from the first website (2 files) to weather.com (over 1,200). You can load
each of them from any of about 1,250 cities.

## What to try

- **Drag the strip** at the bottom to move through time. Everything runs backward too, splashes included.
- **Slow it down** from real time to 1,000×. At 1× you see why nobody notices any of this.
- **Click the globe** to throw a drop of your own and learn the least time light would need to get there and back.
- **Change where you start.** Type a city such as London, or click the globe and pick “Start from.” The start is always
  shown at top left and by a white flag on the globe. From Sydney, Wikipedia answers from Singapore.
- **Just watch.** Nine other readers load pages around the world while you look; click one to join it. The button tours
  the globe by itself.
- **Follow the cables.** Requests hop over land and run through a cable wherever they cross the sea.
- **Click a city** to see what it sent, how long a round trip took and how anyone knows it was that city.
- **Compare pages.** The University of Tokyo's page comes mostly from Chicago. The Government of Tonga's crosses the Pacific.

## Controls

A welcome window explains the picture and the controls on every visit; **Help** or `?` brings it back.

| | Computer | Phone or tablet |
|---|---|---|
| Move around the globe | Left-drag | One finger |
| Rotate and tilt the view | Right-drag, or Shift-drag | Twist two fingers, or slide them up or down |
| Turn north back up | Compass button, or `N` | Compass button |
| Just watch | Button, or `W` | Button |
| Zoom | Scroll, middle-drag, or `+` and `-` | Pinch |
| Throw a drop | Click the globe | Tap the globe |
| Move through time | Drag the strip, or arrow keys (Shift for bigger steps), Home, End | Drag the strip |
| Play or pause | Space | Play button |

## What is measured and what is worked out

- **Measured:** when each request started, connected, was sent, was answered and finished, plus its size, from Chrome's
  own network log.
- **Travel time:** a browser can only time round trips, so each way is drawn as half of the quickest handshake with that
  server. Much slower handshakes are treated as waiting, not travel.
- **Where servers are:** first from clues the server gives in its reply, then its machine name, then a lookup of its
  internet address, which can be wrong. A place is thrown out if light in fiber could not have made the trip in the time
  measured. What is left with no believable place is labeled "Somewhere nearby."
- **The paths** are the shortest way over the globe, and the cables are drawn where that crosses water. Real cables
  wander, and nobody outside the networks can see where.
- **Other start cities are rebuilt, not recorded.** The recordings were made on GitHub's machines in the American
  Midwest. For 16 cities, connections to the main servers were measured from computers really there, through
  [Globalping](https://globalping.io), and the page load is replayed with those times. For any other city, or a server
  that was not measured, the time is worked out from the distance, and the page says so. Either way a request is assumed to
  wait for everything that had arrived before it, and download speed is kept as recorded.
- **The other readers** are the same rebuilt page loads, picked at random. They are not live traffic.

## Record another page

Run the **Record pages** workflow under Actions with `name=https://address`, download the result into
`public/recordings/`, and add a line to `src/pages.js`. It also runs on your own computer with
`npm run record -- name=https://address`, but the file then names the city you are in. Recordings leave out internet
addresses, headers, cookies and everything after a `?`.

## Run it

```
npm install
npm run dev
npm test
```

`npm run measure` repeats the worldwide measurements and refreshes the city list.

Built with three.js and Vite. The globe, drops, splashes and sounds are all made in code. Coastlines and cities are from
Natural Earth (public domain), type is Sofia Sans (Open Font License).
