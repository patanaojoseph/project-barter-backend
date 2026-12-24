import mongoose from "mongoose";

const coinTransactionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "User ID is required"],
      index: true,
    },
    type: {
      type: String,
      enum: {
        values: [
          "SIGNUP_BONUS",
          "TOP_UP",
          "BID_HOLD",
          "BID_RELEASE",
          "TRADE_FEE",
          "REWARD",
        ],
        message: "Invalid coin transaction type",
      },
      required: [true, "Transaction type is required"],
      index: true,
    },
    amount: {
      type: Number,
      required: [true, "Transaction amount is required"],
      validate: {
        validator: (v) => Number.isFinite(v) && v !== 0,
        message: "Transaction amount must be a non-zero finite number",
      },
    },
    balanceAfter: {
      type: Number,
      required: [true, "Balance after transaction is required"],
      min: [0, "Balance after transaction cannot be negative"],
    },
    heldAfter: {
      type: Number,
      required: [true, "Held coins after transaction is required"],
      min: [0, "Held coins after transaction cannot be negative"],
    },
    referenceId: {
      type: String,
      trim: true,
      default: "",
      index: true,
    },
    stripeSessionId: {
      type: String,
      trim: true,
      sparse: true,
      unique: true,
    },
    description: {
      type: String,
      trim: true,
      maxlength: [240, "Description cannot exceed 240 characters"],
      default: "",
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
  },
);

coinTransactionSchema.index({ userId: 1, createdAt: -1 });

// Prevent ledger mutation or deletion to preserve audit integrity
coinTransactionSchema.pre(
  ["updateOne", "findOneAndUpdate", "deleteOne", "findOneAndDelete"],
  function () {
    throw new Error(
      "CoinTransaction records are immutable and cannot be modified or deleted.",
    );
  },
);

const CoinTransaction = mongoose.model(
  "CoinTransaction",
  coinTransactionSchema,
);

export default CoinTransaction;
