import mongoose from 'mongoose';

const { Schema } = mongoose;

const userSchema = new Schema({
  email:          { type: String, unique: true, required: true, lowercase: true },
  hashedPassword: { type: String, required: true },
});

userSchema.set('toJSON', {
  virtuals: true,
  transform: (_doc, ret) => {
    ret.id = ret._id;
    delete ret.hashedPassword;
    delete ret.__v;
    return ret;
  },
});

const User = mongoose.model('User', userSchema);
export default User;
