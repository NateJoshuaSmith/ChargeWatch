-- AlterTable
ALTER TABLE "subscriptions" ADD COLUMN     "plaid_key" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_user_id_plaid_key_key" ON "subscriptions"("user_id", "plaid_key");
