QUIZ-RELAY (Kamera-Relay für das Quiz-Tool)
===========================================

Wozu?
  Die Teilnehmer schicken ihre Kamerabilder an DIESEN Server (eigene Domain,
  https). Das Quiz holt sie dort ab. Auf dem PC, auf dem das Quiz läuft, ist
  dadurch kein Tunnel, keine Portfreigabe und keine Firewall-Einstellung nötig.

  Ablauf:  Teilnehmer-Browser --> Relay (dein Server) --> Quiz-Programm

Was du brauchst
  - einen Server mit Docker (z.B. mit Portainer)
  - eine Subdomain mit https, z.B. https://kamera.deinedomain.de, die über
    deinen Reverse Proxy (Nginx, Nginx Proxy Manager, Caddy, Traefik) auf
    Port 3000 des Containers zeigt
  - einen geheimen Schlüssel (frei wählbar, lang und zufällig)

Installation über Git + Portainer (empfohlen, Updates per Knopfdruck)
  1. Inhalt dieses Ordners in ein Git-Repository legen und pushen
     (z.B. privates GitHub-Repo "quiz-relay"):
        git init && git add . && git commit -m "Quiz-Relay"
        git branch -M main
        git remote add origin https://github.com/DEIN-NAME/quiz-relay.git
        git push -u origin main
  2. Portainer -> Stacks -> Add stack -> "Repository"
        Repository URL:        https://github.com/DEIN-NAME/quiz-relay
        Repository reference:  refs/heads/main
        Compose path:          docker-compose.yml
        Authentication:        bei privatem Repo an + Benutzername + Token (PAT)
        Environment variables: QUIZ_KEYS = dein-geheimer-schluessel
                               (optional RELAY_PORT = 3000)
  3. "Deploy the stack" - Portainer holt den Code und baut den Container.
  4. Test: http://SERVER-IP:3000  ->  "Quiz-Relay läuft."

Update einspielen
  - Änderung ins Repo pushen, dann in Portainer beim Stack:
        "Pull and redeploy"  (Haken "Re-build image" bzw. Force redeployment)
  - Oder automatisch: beim Stack "Automatic updates" einschalten
    (Polling im Intervall oder Webhook).

Alternative ohne Git (Terminal / SSH)
  Ordner auf den Server kopieren, in docker-compose.yml QUIZ_KEYS fest
  eintragen (statt ${QUIZ_KEYS...}) und:   docker compose up -d --build

Reverse Proxy (Nginx, Nginx Proxy Manager, Caddy, Traefik) auf
    Port 3000 des Containers zeigt
  - einen geheimen Schlüssel (frei wählbar, lang und zufällig)

Installation (Variante A: Terminal / SSH)
  1. Ordner QuizRelay auf den Server kopieren, z.B. nach /opt/quiz-relay
  2. In docker-compose.yml bei QUIZ_KEYS den eigenen Schlüssel eintragen
  3. Im Ordner:   docker compose up -d --build
  4. Test:        http://SERVER-IP:3000   ->  "Quiz-Relay läuft."

Installation (Variante B: Portainer)
  1. Nur die Datei server.js per SFTP nach /opt/quiz-relay/server.js legen
  2. Portainer -> Stacks -> Add stack -> Web editor
  3. Inhalt von docker-compose.portainer.yml einfügen, Schlüssel eintragen
  4. Deploy the stack

Mit Traefik (Zertifikat automatisch)
  Statt docker-compose.yml den Compose-Pfad "docker-compose.traefik.yml" nehmen.
  Umgebungsvariablen im Stack: QUIZ_KEYS, RELAY_HOST (z.B. kamera.deinedomain.de),
  bei Bedarf TRAEFIK_NETWORK (Standard "proxy"), TRAEFIK_ENTRYPOINT (Standard
  "websecure"), TRAEFIK_RESOLVER (Standard "letsencrypt") - Namen wie in der
  eigenen Traefik-Konfiguration. Die Subdomain muss per DNS auf den Server zeigen.

Reverse Proxy (anderer Proxy)
  - Domain -> http://quiz-relay:3000 (gleiches Docker-Netzwerk) oder
    http://SERVER-IP:3000
  - https/Zertifikat über den Proxy (z.B. Let's Encrypt)
  - WICHTIG: Pufferung für den Pfad /api/strom ausschalten bzw. Antworten
    sofort durchreichen. Das Relay sendet dafür "X-Accel-Buffering: no"
    (Nginx beachtet das). Bei Nginx Proxy Manager unter "Advanced" ggf.:
        proxy_buffering off;
        proxy_read_timeout 3600s;
  - Hinter Cloudflare (orange Wolke): funktioniert, Streaming ist erlaubt.

Mehrere Quiz-Runden / mehrere Personen
  - QUIZ_KEYS="schluesselA,schluesselB"  (mit Komma trennen)
  - Jeder bekommt seinen eigenen Schlüssel, die Räume sind getrennt.

Einstellung im Quiz-Tool
  Einstellungen -> Kamera-Links ...
    - "Kamera aktiv" anhaken
    - "Relay-Server" wählen
    - Adresse:   https://kamera.deinedomain.de   (ohne / am Ende)
    - Schlüssel: der Schlüssel aus QUIZ_KEYS
    - "Übernehmen & schließen"; oben im Dialog steht "Mit Relay verbunden".
  Dann die Links der Teilnehmer kopieren und verschicken.

Für Bekannte, die sich mit dem PC nicht auskennen
  Alles einmal bei dir im Dialog einstellen. Danach liegt im Quiz-Ordner die
  Datei einstellungen/kamera.properties. Diese Datei in das ZIP der Bekannten
  legen (QuizTool/einstellungen/). Dann startet bei ihr die Kamera von selbst
  im Relay-Modus, sie muss nichts einstellen und nur die Links kopieren.
  (Die Datei enthält deinen Schlüssel - nur an Leute geben, denen du vertraust.
   Besser: für sie einen eigenen Schlüssel in QUIZ_KEYS anlegen.)

Technik / Sicherheit
  - Die Seite für Teilnehmer: /cam/<kürzel>  (Kürzel kommt vom Quiz)
  - Bilder werden nur im Arbeitsspeicher weitergereicht, nichts wird gespeichert.
  - Ohne Schlüssel kann niemand Bilder abholen. Links funktionieren erst,
    wenn das Quiz sie angemeldet hat (Quiz läuft, Kamera aktiv).
  - Ohne https verweigert der Browser die Kamera: unbedingt https verwenden.
