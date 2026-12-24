ALTER TABLE "restaurantes" ADD COLUMN "recebe_online" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "restaurantes" ADD COLUMN "recebe_na_entrega" boolean DEFAULT true NOT NULL;