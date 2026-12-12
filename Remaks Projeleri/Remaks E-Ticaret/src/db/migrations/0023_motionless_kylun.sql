CREATE TABLE "home_section_stats" (
	"day" text NOT NULL,
	"section" text NOT NULL,
	"views" integer DEFAULT 0 NOT NULL,
	"clicks" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "home_section_stats_day_section_pk" PRIMARY KEY("day","section")
);
