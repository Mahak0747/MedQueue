import TokenCounter from "../models/TokenCounter.js";
import { formatTokenNumber } from "../utils/dateHelpers.js";

// Atomic findOneAndUpdate works cleanly on standalone MongoDB without multi-doc transactions
export const generateNextToken = async (clinicId, doctorId, dateStr) => {
  const counter = await TokenCounter.findOneAndUpdate(
    { clinicId, doctorId, date: dateStr },
    { $inc: { seq: 1 } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
  return {
    tokenSequence: counter.seq,
    tokenNumber: formatTokenNumber(counter.seq),
  };
};

// If an appointment could not be saved after a token was issued (e.g. the slot was just taken by
// someone else), hand the token back so numbering stays gap-free. Only succeeds when no later token
// has been issued in the meantime; otherwise a harmless gap remains.
export const releaseToken = async (clinicId, doctorId, dateStr, tokenSequence) => {
  try {
    await TokenCounter.updateOne(
      { clinicId, doctorId, date: dateStr, seq: tokenSequence },
      { $inc: { seq: -1 } }
    );
  } catch {
    // best effort only
  }
};
