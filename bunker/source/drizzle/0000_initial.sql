CREATE TABLE IF NOT EXISTS game_rooms (id TEXT PRIMARY KEY, version INTEGER NOT NULL, data TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS cards_profession (id INTEGER PRIMARY KEY, text TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS cards_biology (id INTEGER PRIMARY KEY, text TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS cards_health (id INTEGER PRIMARY KEY, text TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS cards_hobby (id INTEGER PRIMARY KEY, text TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS cards_baggage (id INTEGER PRIMARY KEY, text TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS cards_fact (id INTEGER PRIMARY KEY, text TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS cards_skill (id INTEGER PRIMARY KEY, text TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS cards_catastrophe (id INTEGER PRIMARY KEY, text TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS cards_shelter (id INTEGER PRIMARY KEY, text TEXT NOT NULL);
