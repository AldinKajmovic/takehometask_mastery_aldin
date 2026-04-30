import mongoose from 'mongoose';

const { Schema } = mongoose;

const documentSchema = new Schema({
  userId:         { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  filename:       { type: String, required: true },
  // pdf, img etc
  sourceFormat:   { type: String, required: true },
  status: {
    type: String,
    required: true,
    default: 'uploaded',
    enum: ['uploaded', 'needs_review', 'validated', 'rejected'],
  },
  // invoice, purchase order etc.
  documentType:   String,
  supplier:       String,
  documentNumber: { type: String, index: true },
  issueDate:      String,
  dueDate:        String,
  currency:       String,
  subtotal:       Number,
  tax:            Number,
  discount:       Number,
  total:          Number,
  lineItems: [{
    description: String,
    quantity:    Number,
    unitPrice:   Number,
    total:       Number,
  }],
  issues: [{
    code:     String,
    severity: { type: String, enum: ['error', 'warning'] },
    message:  String,
    field:    String,
  }],
  rawText: String,
});

// Virtual "id" so JSON output has "id" instead of only "_id".
documentSchema.set('toJSON', {
  virtuals: true,
  transform: (_doc, ret) => {
    ret.id = ret._id;
    delete ret.__v;
    return ret;
  },
});

const Document = mongoose.model('Document', documentSchema);
export default Document;
