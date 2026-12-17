ALTER TABLE "restaurantes" ADD COLUMN "distribuir_mesas" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Lojas que já tinham garçom escolhido em alguma mesa continuam com as mesas distribuídas.
UPDATE "restaurantes" SET "distribuir_mesas" = true WHERE "id" IN (SELECT "restaurante_id" FROM "mesas" WHERE "garcom_id" IS NOT NULL AND "ativa" = true);
