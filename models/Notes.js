const mongoose = require('mongoose');

const notesSchema = new mongoose.Schema(
	{
		heading: {
			type: String,
			required: true,
		},
		content: {
			type: String,
		},
		archived: {
			type: Boolean,
			default: false,
		},
		timeArchived: {
			type: Date,
			default: null,
		},
		userId: {
			type: mongoose.Schema.Types.ObjectId,
			ref: 'User',
			required: true,
		},
	},
	{ timestamps: true }
);

module.exports = mongoose.model('Notes', notesSchema);
