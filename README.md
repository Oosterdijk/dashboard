# Netwurker Dashboard

Persoonlijk dashboard in de huisstijl van netwurker.nl (papier, inkt en één oranje cursor) voor telefoon en desktop. Volgt automatisch licht/donker van je apparaat. Eén `index.html`, geen build-stap, geen framework.

## Modules

| Paneel | Wat | Databron |
|---|---|---|
| Klok | Lokale tijd, wereldklokken (SF, New York, Londen, Tokio), UTC, Unix-epoch, hex, binair, ISO-week, voortgang dag/week/jaar, aftelling naar de volgende "ronde" epoch | je apparaat |
| Frametime-trace | Live oscilloscoop van je render-snelheid (fps / ms per frame) | je browser |
| Weer | Actueel weer + ASCII-icoon, regen in de komende 2 uur per kwartier, 24-uursgrafiek met regenkans, verwachting voor 3 dagen, stad zoeken | [Open-Meteo](https://open-meteo.com) (geen API-key) |
| Systeem | Cores, geheugen, scherm, netwerk, batterij, JS-heap, uptime | browser-API's |
| ISS-tracker | Live positie op een gestippelde wereldkaart, baanvoorspelling, afstand tot jouw stad, volgende passage binnen 1.500 km | [wheretheiss.at](https://wheretheiss.at) |
| Taken | Takenlijst als `git log` (commit, merge, revert) + grafiek van afgeronde taken per dag (14 dagen) | `localStorage` |
| Toolbox | JWT-decoder, Base64, SHA-1/256/512, UUID, epoch-converter, kleur, URL-encode, regex-tester, cron-uitlegger met volgende runs, diff, wachtwoordgenerator, QR-code | lokaal (QR-bibliotheek via cdnjs) |
| Notities | Meerdere markdown-notities met live voorbeeld en aanvinkbare taken | `localStorage` |
| Netwerk | CIDR/subnet-calculator, je publieke IP, DNS-lookup (DoH), whois via RDAP | lokaal, ipify, Cloudflare 1.1.1.1, rdap.org |
| Hacker News | Top 10 | HN Firebase-API |
| Focus | Pomodoro 25/5 met blokjes-voortgang | `localStorage` |
| GitHub | Activiteit-heatmap (13 weken), CI-status per repo (✔/✘), open PR's, commits, streak, drukste dag, recente repos en events. Koppel met `github <naam>` | GitHub REST-API (publiek, geen token) |
| Uptime | Ping-monitor voor je eigen sites: status, latency, sparkline, uptime-% | `fetch` vanuit je browser |
| Snake | Spelletje in de huisstijl, pijltjes/wasd/swipe, highscore | `localStorage` |
| Ticker | BTC, ETH, SOL, DOGE, ADA in euro | [CoinGecko](https://www.coingecko.com/en/api) |

Valt een feed weg (offline, geblokkeerd), dan toont het paneel duidelijk gemarkeerde voorbeelddata of, bij de ISS, een berekende baan.

## Bediening

- `Ctrl K` of `/`: commando-palet (`help`, `theme donker`, `weather Utrecht`, `todo boodschappen`, `pomo start`, `uuid`, `tool jwt`, `glitch`, `reboot`, `sudo …`)
- `j` / `k`: volgend / vorig paneel, `gg` / `G`: boven / onder
- `t`: nieuwe taak, `p`: focus-timer, `1` `2` `3`: weergave auto/licht/donker, `?`: hulp
- `s`: Snake, `,`: instellingen (stad, GitHub, weergave, back-up/import als JSON, alles wissen)
- Commando's ook: `github <naam>`, `site <url>`, `snake`, `settings`, `export`, `dig <domein> [type]`, `whois <domein>`, `ipcalc <cidr>`, `myip`, `note`
- Op de telefoon: dock onderin met `>_`, `?` en de timer
- Easter egg: de Konami-code

## Draaien

```bash
python3 -m http.server 8080   # open http://localhost:8080
```

## Online zetten (GitHub Pages)

1. Merge naar `main`.
2. Repo → Settings → Pages → *Deploy from a branch* → `main` / root.
3. Open de URL op je telefoon → *Zet op beginscherm*: draait daarna als app (PWA, werkt offline voor de schil).
