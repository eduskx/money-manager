-- Der Klappzustand der Blöcke liegt jetzt auf dem Gerät (localStorage), nicht
-- mehr am Nutzer. Gleiche Überlegung wie bei Hell/Dunkel: Ob ein Block
-- eingeklappt ist, hängt am Gerät und am Moment, nicht am Konto.
--
-- Die Spalte fällt damit ersatzlos weg. Es geht nichts Wichtiges verloren –
-- reine UI-Erinnerung; jeder Nutzer startet danach mit lauter offenen Blöcken,
-- bis sein Gerät wieder etwas gespeichert hat.

-- AlterTable
ALTER TABLE "User" DROP COLUMN "collapsed";
