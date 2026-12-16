CREATE TABLE "MessageImage" (
    "messageId" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    CONSTRAINT "MessageImage_pkey" PRIMARY KEY ("messageId"),
    CONSTRAINT "MessageImage_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
