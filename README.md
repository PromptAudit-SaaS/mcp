# @promptaudit/mcp

![PromptAudit MCP – lokale Maskierung für MCP-Clients und Terminal](https://raw.githubusercontent.com/PromptAudit-SaaS/mcp/main/assets/banner.png)

Lokale Maskierung von Personendaten und Entwicklergeheimnissen für MCP-Clients und die Kommandozeile.

- MIT · keine Laufzeit-Abhängigkeiten · stdio · keine Netzwerkaufrufe im Paket
- Gemeinsamer lokaler Kern: `@promptaudit/shield`
- Prüfsummen für IBAN, Kreditkarten und ABA-Routing; SSN-Regeln
- Keine Registrierung, Telemetrie oder Lizenzprüfung; keine proprietären Plattformmodule

**Wichtig:** Nur explizit übergebener Text wird verarbeitet. Die Installation fängt Eingaben oder andere Werkzeuge nicht automatisch ab. Bereits an ein Modell gesendete Originale werden durch einen späteren Maskierungsaufruf nicht zurückgeholt.

## Beispiel mit fiktiven Daten

```text
DB_PASSWORD=fictional-password
Kontakt jane@example.com

DB_PASSWORD=[SECRET_1]
Kontakt [EMAIL_1]
```

## Einrichtung: zuerst Vorschau, dann ausdrückliche Änderung

Die folgenden Befehle gelten nach Veröffentlichung von Version 0.1.2:

```bash
npx @promptaudit/mcp@0.1.2 init
npx @promptaudit/mcp@0.1.2 init --client cursor --write
```

Clients: `claude` (Claude Desktop), `cursor`, `windsurf`, `all`. Ohne Auswahl werden nur vorhandene Konfigurationsordner berücksichtigt; das ist keine Prüfung, ob das Programm installiert oder gestartet ist. Eine explizite Clientauswahl kann den Ordner erstellen. Keine Konfiguration wird ohne `--write` verändert. Bestehende Dateien erhalten eine private Sicherung neben dem Original; andere Server bleiben erhalten. Abweichende PromptAudit-Einträge, defektes JSON und symbolische Links werden verweigert, nicht überschrieben. Bei mehreren Clients können frühere Änderungen bestehen bleiben, wenn ein späterer Client einen Konflikt hat.

| Clientprofil | Konfigurationsdatei |
|---|---|
| Cursor | `~/.cursor/mcp.json` |
| Windsurf | `~/.codeium/windsurf/mcp_config.json` |
| Claude Desktop, macOS | `~/Library/Application Support/Claude/claude_desktop_config.json` |
| Claude Desktop, Windows | `%APPDATA%/Claude/claude_desktop_config.json` |
| Claude-Profil, Linux | `~/.config/Claude/claude_desktop_config.json` (keine Zusage offizieller Linux-Unterstützung) |

Die Dateiprofile sind automatisch mit fiktiven Konfigurationen geprüft, nicht in echten Editorinstallationen. Aktuelle Programmversionen können andere Pfade oder zusätzliche Freigaben benötigen. Claude Code ist kein automatisch eingerichtetes Profil dieses Releases.

Alternativ manuell für einen stdio-MCP-Client:

```json
{
  "mcpServers": {
    "promptaudit": {
      "command": "npx",
      "args": ["-y", "@promptaudit/mcp@0.1.2"]
    }
  }
}
```

`npx` selbst kann das Paket aus npm laden. Für Offline-Betrieb das veröffentlichte Paket vorher lokal installieren und den lokalen ausführbaren Befehl `promptaudit-mcp` konfigurieren. Das Paket öffnet selbst keine Netzwerkverbindung.

## Werkzeuge und Datenfluss

| Werkzeug | Ausgabe | Verhalten bei Wiederholung |
|---|---|---|
| `mask_text` | Maskierter Text, Kategorieanzahl und lokale `session_id`; keine Zuordnungstabelle | Neue Sitzung, deshalb nicht idempotent |
| `scan_text` | Kategorieanzahl und `clean`, keine Fundwerte oder Sitzung | Idempotent |
| `mask_json` | Maskierte JSON-Zeichenkettenwerte, Kategorien und `session_id` | Neue Sitzung |
| `restore_json` | **Originale an den Client**, JSON-sicher escaped | Innerhalb der Sitzung idempotent |
| `restore_text` | **Originale an den aufrufenden Client** | Innerhalb der gültigen Sitzung idempotent |

Alle vier MCP-Werkzeughinweise sind deklariert. Sie sind beschreibende Metadaten, keine technische Zugriffssperre oder externe Qualitätszusage.

**Wiederherstellungsgrenze:** `restore_text` liefert Originale als MCP-Antwort zurück. Der Client kann diese an sein Modell weitergeben. Wenn Originale ausschliesslich lokal bleiben müssen, die Wiederherstellung mit der Shield-Bibliothek ausserhalb des Modellkontexts durchführen, nicht über das MCP-Werkzeug. Die Zuordnungstabelle selbst bleibt im Serverprozess.

Sitzungen verfallen spätestens **60 Minuten ab Erstellung**, nicht nach Inaktivität. Höchstens 500 Sitzungen und 8 Millionen gespeicherte Zuordnungszeichen; ältere Sitzungen können vorher verdrängt werden. Maximal 1 Million Eingabezeichen pro Aufruf. Nach Prozessende sind Sitzungen nicht wiederherstellbar. Das Entfernen von Referenzen ist keine garantierte physische RAM-Löschung; Betriebssystem, Speicherabbilder und der Client liegen ausserhalb dieser Grenze.

## Eigene Schutzbegriffe und JSON

`mask_text`, `scan_text` und `mask_json` akzeptieren optional `custom_terms`: maximal 1000 Begriffe mit je 1–256 UTF-16-Zeichen. Ganze Wörter, ohne Unterscheidung der Gross-/Kleinschreibung; keine regulären Ausdrücke. Begriffe gelten nur für den Aufruf und erweitern die eingebauten Muster.

```json
{"name":"mask_json","arguments":{"json":"{\"project\":\"Orion\",\"contact\":\"jane@example.com\",\"amount\":9007199254740993}","custom_terms":["Orion"]}}
```

Für JSON immer `restore_json` mit der zurückgegebenen `session_id` verwenden: Anführungszeichen und Zeilenumbrüche in Originalen werden korrekt escaped. `restore_text` ist kein JSON-Serializer. Die Wiederherstellung bleibt eine bewusste Offenlegung an den Client. Eigene Begriffe erzeugen die Kategorie `TERM`. Platzhalterähnliche Werte werden beim neuen JSON-/Begriffspfad reserviert; der ältere Textpfad ohne Begriffsliste bleibt unverändert.

## Terminal und CI

```bash
promptaudit-mcp mask prompt.txt
git diff --no-ext-diff | promptaudit-mcp scan
promptaudit-mcp scan fixture.txt
```

`scan`: Status 0 = kein Muster erkannt, 1 = Funde, 2 = Eingabe-/Verarbeitungsfehler. `clean: true` bedeutet ausschliesslich «kein unterstütztes Muster erkannt». `mask` schreibt keine Quelldatei um. Ausgaben können unerkannte sensible Daten enthalten und müssen vor Weitergabe geprüft werden. Dateizugriffe gibt es nur im CLI bei expliziter Dateiangabe; das MCP hat keine Datei- oder Git-Zugriffswerkzeuge.

Geeignet als lokaler Baustein für Textvorbereitung, Support-Logs und Git-Diffs. Auch Nicht-Entwickler können einen kompatiblen MCP-Client verwenden; entscheidend ist der Datenfluss, nicht der Beruf. Lovable oder Webchats können bereits lokal maskierten Text erhalten, aber es besteht keine direkte automatische Anbindung an diesen stdio-Server.

## Erkannte Muster

OpenAI-/Anthropic-/AWS-/GitHub-/Slack-Schlüssel, private Schlüsselblöcke, JWTs, credential-haltige PostgreSQL-/MySQL-/MongoDB-/Redis-/AMQP-URLs, Bearer-Werte und typische `.env`-Passwort-/Secret-/Token-Zuweisungen; dazu IBAN, Kreditkarten, US-SSN, ABA-Routing, E-Mail, internationale Telefonnummern und Namen nach englischen Titeln.

Die Regeln sind Mustererkennung, kein Sprachverständnis. Neue Schlüsselarten, Namen ohne Titel, freie Adressen, kodierte Werte und komplexe oder mehrzeilige `.env`-Werte können unerkannt bleiben. `mask_json` verarbeitet serialisiertes JSON: ausschliesslich Zeichenkettenwerte, maximal 64 Verschachtelungsebenen und 50'000 Zeichenketten. Schlüssel, Zahlenlexeme (auch grosse Ganzzahlen), Leerraum und Struktur bleiben unverändert. Sie werden nicht geschützt. Ungültige Eingaben werden verweigert. CSV-Verarbeitung ist kein Bestandteil dieses Releases; syntaktische Gültigkeit nach freier Textmaskierung wird nicht zugesichert. Vorhandene platzhalterähnliche Eingaben können bei Wiederherstellung kollidieren. Normalisierung entfernt unsichtbare Zeichen und vereinheitlicht Vollbreitenzeichen; die Wiederherstellung ist bezogen auf diese normalisierten Werte.

## Entwicklung und Prüfung

Im Paketverzeichnis:

```bash
bun test src
bun run build
node dist/cli.js --version
```

Der Build bündelt ausschliesslich diesen Adapter und `packages/shield`; Node.js ab Version 18. Tests verwenden fiktive Werte und decken Werkzeuge, Sitzungsablauf, Einrichtung, CLI und stdio ab. Keine Garantie für automatische Verzeichnisnoten oder Zertifizierung.

Projekt: [PromptAudit](https://promptaudit.ch) · MIT © PromptAudit
