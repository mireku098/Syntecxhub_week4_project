const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  username: {
    type: String,
    required: true,
    unique: true
  },

  email: {
    type: String,
    required: true,
    unique: true
  },

  password: {
    type: String,
    required: true
  },

  role: {
  type: String,
  enum: ['user', 'admin'],
  default: 'user'
  },
  
  isBlocked: {
    type: Boolean,
    default: false
  } 
}, {
  toJSON: { 
    virtuals: true,
    transform: (document, returnedObject) => {
    delete returnedObject.password;
    return returnedObject;
  },
   }
 
});

userSchema.virtual('notes', {
  ref: 'Notes',
  localField: '_id',
  foreignField: 'userId'
});

module.exports = mongoose.model('User', userSchema);