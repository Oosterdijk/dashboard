# Netwurker Dashboard

Persoonlijk dashboard in de huisstijl van netwurker.nl (papier, inkt en één oranje cursor) voor telefoon en desktop. Volgt automatisch licht/donker van je apparaat. Eén `index.html`, geen build-stap, geen framework.

## Modules

| Paneel | Wat | Databron |
|---|---|---|
| Klok | Lokale tijd, wereldklokken (SF, New York, Londen, Tokio), UTC, Unix-epoch, hex, binair, ISO-week, voortgang dag/week/jaar, aftelling naar de volgende "ronde" epoch | je apparaat |
| Frametime-trace | Live oscilloscoop van je render-snelheid (fps / ms per frame) | je browser |
| Weer | Meerdere plaatsen (standaard Eanjum, Aldwâld en Drachten, in één API-verzoek), actueel weer + ASCII-icoon, regen in de komende 2 uur per kwartier, 24-uursgrafiek met regenkans, verwachting voor 3 dagen, stad zoeken | [Open-Meteo](https://open-meteo.com) (geen API-key) |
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
- `-` / `+`: alles kleiner of groter op dit apparaat (klein, normaal, groot; ook bij instellingen)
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

## Homelab-API (Proxmox, back-ups, Coolify, meldingen, sync)

Een kleine Node-server (`api/server.mjs`, geen dependencies) die het dashboard serveert én je homelab ontsluit. Je API-sleutels blijven op de server; het dashboard praat er alleen mee via één eigen token (`DASH_TOKEN`).

| Endpoint | Wat |
|---|---|
| `GET /api/health` | publiek, alleen "ik leef" (voor de healthcheck) |
| `GET /api/status` | welke koppelingen aan staan + actuele meldingen |
| `GET /api/proxmox` | nodes (CPU/RAM/opslag) en alle VM's/containers |
| `POST /api/proxmox/{node}/{qemu\|lxc}/{vmid}/{start\|shutdown\|stop\|reboot}` | aan/uit, alleen met `ALLOW_POWER=1` |
| `GET /api/pbs` | datastore-gebruik en laatste back-up per VM/CT |
| `GET /api/coolify` · `POST /api/coolify/{uuid}/deploy` | apps, status en redeploy |
| `GET/PUT /api/sync` | taken, notities, sites en instellingen gelijk tussen apparaten |
| `POST /api/notify/test` | testmelding naar ntfy |

Daarnaast draait er een monitor (elke 60 s): je sites, Proxmox-nodes en back-ups ouder dan `BACKUP_MAX_AGE_H`. Bij een verandering (stuk én weer hersteld) krijg je een ntfy-melding op je telefoon. Een site moet 2× achter elkaar falen voordat je een melding krijgt.

### Installeren op Coolify

1. **Tokens aanmaken** (alleen-lezen waar het kan):
   - Proxmox VE: Datacenter → Permissions → Users → `dashboard@pve` toevoegen. Daarna API Tokens → token `netwurker` (vinkje *Privilege Separation* uit, of geef de token zelf de rechten). Rol `PVEAuditor` op `/`, en voor aan/uit ook `PVEVMUser` (bevat `VM.PowerMgmt`).
   - Proxmox Backup Server: Configuration → Access Control → user `dashboard@pbs` + API token, rol `DatastoreAudit` op `/datastore`.
   - Coolify: Keys & Tokens → API tokens → token met *read* en *deploy*.
   - ntfy: kies een lange, onraadbare topic-naam (of gebruik een access token op je eigen ntfy-server). Installeer de ntfy-app op je telefoon en abonneer je op dat topic.
2. **In Coolify**: New Resource → je `dashboard`-repo → buildpack *Docker Compose* (of *Dockerfile*). Vul de variabelen uit `.env.example` in onder Environment Variables. `DASH_TOKEN` maak je met `openssl rand -hex 24`.
3. Geef het een domein (bijv. `dash.jouwdomein.nl`) en deploy. Zet er bij voorkeur ook Cloudflare Access of Traefik basic-auth voor als het van buiten bereikbaar is.
4. Open het dashboard op dat domein → `,` (instellingen) → plak `DASH_TOKEN` → **Verbind**. Het adresveld mag leeg blijven als het dashboard door de API zelf wordt geserveerd.
5. Doe hetzelfde op je telefoon: daarna synchroniseren taken, notities en sites automatisch.

Lokaal proberen: `cp .env.example .env`, vul in, en `docker compose up --build` (of `node api/server.mjs` met de variabelen in je shell).

**Veiligheid**: de token zit in de `localStorage` van je browser en gaat níet mee in de JSON-back-up. Na 20 foute pogingen blokkeert de API dat IP 10 minuten. Aan/uit-knoppen werken pas met `ALLOW_POWER=1` en vragen in het dashboard om een tweede klik.
