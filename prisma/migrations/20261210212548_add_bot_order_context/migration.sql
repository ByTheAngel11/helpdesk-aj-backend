-- AlterTable
ALTER TABLE "bot_sessions" ADD COLUMN     "awaiting_order_selection" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "selected_order_code" VARCHAR(24);
