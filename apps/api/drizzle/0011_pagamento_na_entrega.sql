ALTER TYPE "public"."forma_pagamento" ADD VALUE 'dinheiro';--> statement-breakpoint
ALTER TYPE "public"."forma_pagamento" ADD VALUE 'debito';--> statement-breakpoint
ALTER TABLE "pedidos" ADD COLUMN "troco_para_centavos" integer;