# Slotiva – aktualizace a přesun databáze

Tato verze vychází z hlavního projektu `SLOTIVA-HLAVNI-V3` v dodaném archivu `Slotiva.zip`. Používej Node.js 24.

```sh
npm ci
npm test
npm start
```

Doma se aplikace otevře na `http://localhost:3000`. Na produkci nastav integrace a tajné hodnoty v nastavení hostingu. Soubor `.env.example` obsahuje prázdné položky pro jejich názvy.

## Fotky z telefonu

Aplikace přijímá běžné HEIC/HEIF (HEVC), JPEG, PNG, WebP, GIF a AVIF do 20 MiB a 25 Mpx. U animací se uloží statický snímek. Některé sekvence, varianty kodeků a další formáty mohou vyžadovat export z galerie do JPEG nebo PNG. Pro 48Mpx snímek stačí export menší kopie. Průhlednost zachová WebP nebo PNG, při použití JPEG bude pozadí bílé.

Po výběru se z originálu na serveru připraví menší náhled bez metadat. Originál se neukládá. V náhledu můžeš upravit přiblížení a polohu nebo použít celý obrázek. Profil a fotografie týmu ve výchozím stavu používají čtverec, pozadí 16:9 a logo celý obrázek. Potvrzený výřez loga nebo pozadí následně ulož tlačítkem **Uložit změny**.

## Hosting a cena

| Varianta | Přibližná cena za měsíc | Provoz |
| --- | --- | --- |
| Render, 512 MB a disk 1 GB | 7,25 USD před případnými poplatky | Jedna instance blízko ČR ve Frankfurtu, trvalá SQLite včetně obrázků. |
| Railway s volume | Minimum 5 USD na Hobby, vyšší podle spotřeby | Stejná databáze a jedna instance. Sleduj reálnou spotřebu a zvol plán podle účelu služby. |
| Render + Neon PostgreSQL + Cloudflare R2 | Server od 7 USD, databáze a úložiště podle tarifu a využití | Další etapa při růstu. Bezplatné kvóty se hodí k ověřování. |

Doména, daně, SMTP, SMS a překročení kvót mohou cenu navýšit. [Ceník Renderu](https://render.com/pricing) · [Ceník Railway](https://railway.com/pricing) · [Ceník Neonu](https://neon.com/pricing) · [Ceník Cloudflare R2](https://developers.cloudflare.com/r2/pricing/)

## Připrav nový server

1. Rozbal aktualizovaný projekt a nahraj jeho obsah do kořene určeného repozitáře nebo nastav odpovídající **Root Directory**. Připoj správnou větev. Nastav sestavení `npm ci --omit=dev`, spuštění `npm start` a kontrolu `/healthz`.
2. Připoj placený trvalý disk/volume, třeba na cestu `/data`, a nastav `DATA_DIR=/data`. Ponech jednu repliku. Render může použít dodaný `render.yaml`. Railway má `railway.json`, volume připoj v jeho rozhraní. Disk připojený na Renderu může znamenat krátký výpadek při nasazení. [Disky Renderu](https://render.com/docs/disks) · [Volumes Railway](https://docs.railway.com/volumes)
3. Nastav `NODE_ENV=production`, `PUBLIC_BASE_URL=https://...` a dlouhý stabilní `SESSION_SECRET`. Při migraci použij stejný klíč jako na zdroji, jinak přestanou fungovat existující relace a dešifrování tokenů Google. Pokud ho předchozí server vytvořil v `DATA_DIR/.secret`, přenes jeho hodnotu přes nastavení tajných proměnných. Obnov případné `ADMIN_EMAILS`, Google OAuth, SMTP a SMS podle původního provozu.
4. Pokud přenášíš existující data, spusť cíl nejprve pomocí `npm run maintenance`. Tím zůstane dostupný přenos přes SSH a aplikace zatím neotevře databázi ani nepřijme zápisy. Čerstvá instalace může rovnou použít `npm start`.

## Přenes existující data

1. Vyzkoušej postup na neveřejném cíli a porovnej účty, rezervace a fotky. Pro finální přesun zastav nové zápisy na zdroji, počkej na dokončení rozpracovaných požadavků a teprve poté udělej finální export. Na zdroji s trvalým diskem lze použít režim údržby na hostingu nebo přepnout startovací příkaz na `npm run maintenance`, pokud už má tuto verzi a databázi bezpečně uloženou.
2. Pokud máš zdrojovou SQLite na disku se Shell/SSH, zkopíruj ji příkazem níže. Příkaz zahrne potvrzené transakce z WAL a ověří integritu, vazby a počty hlavních tabulek. Spouštěj jej z aktualizovaného projektu na stroji, který databázi vidí. Adresář výstupu musí existovat.

   ```sh
   npm run db -- copy /data/slotiva.db /tmp/slotiva-export.db
   ```

   Starý **Render Free se zapnutým Upstash** umí obnovit poslední dokončený snapshot. Pro obnovu nastav v prostředí `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, původní `SESSION_SECRET` a přesný `UPSTASH_SNAPSHOT_KEY`. Příkaz spusť ve vlastním bezpečném prostředí. Před finálním exportem ověř čas poslední zálohy proti poslední rezervaci, protože vzdálená záloha běží na pozadí.

   ```sh
   npm run db -- from-upstash ./slotiva-export.db
   ```

   Pokud je jediná kopie na běžícím Render Free bez zálohy, službu před zajištěním kopie nenasazuj znovu, nerestartuj ani nepřepínej plán. Free nemá SSH a lokální soubory mohou zmizet. Z tohoto ZIPu takovou databázi obnovit nelze. [Omezení Render Free](https://render.com/docs/free) · [Přístup k souborům na Renderu](https://render.com/docs/ssh)

3. Přenes soubor bezpečným kanálem do soukromé cesty na cílovém serveru. Render podporuje `scp -s` podle příkazu SSH ze stránky služby. Na Railway použij SSH s bezpečným přenosem, například přes dočasné soukromé cloudové úložiště a krátkodobý přístup. Před spuštěním aplikace importuj do nového cíle. Příkazy existující databázi nepřepíšou.

   ```sh
   npm run db -- copy /tmp/slotiva-export.db /data/slotiva.db
   npm run db -- check /data/slotiva.db
   ```

4. Porovnej počty tabulek s exportem. Nastav `SLOTIVA_REQUIRE_DB=1` a vrať startovací příkaz na `npm start`. Chybějící databáze teď zastaví start místo vytvoření prázdné instalace. Proměnné Upstash na cíli můžeš vynechat, pokud pro něj nastavíš samostatné zálohování. Zdroj i cíl nenechávej zapisovat do stejného snapshotu.
5. Ověř `/healthz`, přihlášení majitele i zaměstnance, existující rezervaci, nový termín, veřejný obrázek a uložení fotky. Restartuj cíl a kontroly zopakuj. Pak přepni doménu v nastavení hostingu a DNS. Aktualizuj `PUBLIC_BASE_URL` a u Google povol stejnou adresu s cestou `/auth/google/callback`. Vyčkej na HTTPS, zkontroluj veřejné odkazy a úspěšnou zkušební rezervaci.
6. Při problému před otevřením zápisů lze vrátit doménu na původní službu. Pokud už cíl přijal rezervace, nejprve jej přepni do údržby a exportuj jeho aktuální stav. Před návratem zachovej nové zápisy jejich přenesením nebo kontrolovaným sloučením. Samotné přepnutí DNS je na starý server nepřenese.

## Pravidelné zálohy

Disk chrání databázi při redeployi. Denně ulož ověřený SQLite export s datem do šifrovaného úložiště mimo hosting. Uchovávej například sedm denních a čtyři týdenní kopie a jednou měsíčně ověř obnovu do prázdného neveřejného prostředí. Stabilní `SESSION_SECRET` zálohuj odděleně ve správci tajných údajů. Export obsahuje soukromé kontakty, rezervace a data účtů. Po bezpečném uložení odstraň pracovní kopie ze složky pro přenos.

## Další etapa – PostgreSQL a objektové úložiště

Až bude potřeba škálovat za jednu instanci, převeď databázovou vrstvu z `node:sqlite` na asynchronní PostgreSQL a nahraď SQLite dotazy i transakční předpoklady. Zachovej ID, vazby a pořadí importu majitelů a zaměstnanců, porovnávání e-mailů a slugů bez ohledu na velikost písmen, UTC časy, časová pásma v nastaveních a šifrované tokeny Google. Kritický je souběžný zápis rezervací. Ochranu proti překryvu potvrzených termínů v jednom kalendáři ověř i při dvou požadavcích na různých instancích.

Fotky převeď z `users.avatar_data` a JSON nastavení loga a pozadí do R2 přes opakovatelný import. Ukládej schválené výřezy pod klíče s ID firmy a otiskem souboru. Do PostgreSQL ulož klíč a metadata až po ověření zápisu objektu. Ověř počty a otisky před přepnutím čtení. U historických obrázků během přechodu zachovej čtení z původního pole a soubory odmazávej až po ověření, že už na ně žádný záznam neodkazuje. Pro veřejné rezervační stránky zpřístupni jen média používaná na těchto stránkách.

Tento balík nasazuje SQLite na trvalém disku, s migrací SQLite → SQLite. Přepnutí na Neon/R2 vyžaduje samostatnou implementaci a testovací import.
