require('dotenv').config();

const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('./models/User');
const Notes = require('./models/Notes');
const auth = require('./middleware/auth');
const requireAdmin = require('./middleware/requireAdmin');
const AuditLog = require('./models/AuditLog');

// Ensure the audit action enum accepts user deletion records.
const auditActionPath = AuditLog.schema.path('action');
if (auditActionPath && !auditActionPath.enumValues.includes('user_deleted')) {
	auditActionPath.enum('user_deleted');
}

const app = express();
const port = process.env.PORT || 3000;
app.use(express.json());

// Health check route to confirm that the server is running.
app.get('/', (req, res) => {
	res.json({ status: 'ok' });
});

// Register a new user account.
app.post('/auth/register', async (req, res) => {
	const { username, email, password } = req.body;
	if (!username || !email || !password) {
		return res.status(400).json({ error: 'Username, email, and password are required' });
	}

	try {
		const hashedPassword = await bcrypt.hash(password, 10);
		const user = new User({ username, email, password: hashedPassword });
		await user.save();

		const safeUser = user.toObject();
		delete safeUser.password;
		return res.status(201).json(safeUser);
	} catch (error) {
		if (error.code === 11000) {
			return res.status(409).json({ error: 'Username or email already exists' });
		}
		return res.status(500).json({ error: 'Failed to register user' });
	}
});

// Change a user's role and record the administrative action.
app.patch('/admin/users/:id/role', auth, requireAdmin, async (req, res) => {
	const { id } = req.params;
	if (!mongoose.Types.ObjectId.isValid(id)) {
		return res.status(400).json({ error: 'Invalid user ID' });
	}

	const { role } = req.body;
	if (role !== 'user' && role !== 'admin') {
		return res.status(400).json({ error: 'Role must be user or admin' });
	}

	try {
		const user = await User.findById(id);
		if (!user) {
			return res.status(404).json({ error: 'User not found' });
		}

		const previousRole = user.role;
		if (previousRole === role) {
			return res.json({ message: 'User already has this role', user: { id: user._id, role: user.role } });
		}

		user.role = role;
		await user.save();

		await AuditLog.create({
			actorId: req.userId,
			targetUserId: user._id,
			action: 'role_changed',
			details: `Changed role from ${previousRole} to ${role}`
		});

		return res.json({ message: 'User role updated', user: { id: user._id, role: user.role } });
	} catch (error) {
		return res.status(500).json({ error: 'Failed to update user role' });
	}
});

// Block or unblock a user and record the administrative action.
app.patch('/admin/users/:id/block', auth, requireAdmin, async (req, res) => {
	const { id } = req.params;
	if (!mongoose.Types.ObjectId.isValid(id)) {
		return res.status(400).json({ error: 'Invalid user ID' });
	}

	const { isBlocked } = req.body;
	if (typeof isBlocked !== 'boolean') {
		return res.status(400).json({ error: 'isBlocked must be a Boolean' });
	}

	if (isBlocked && id === String(req.userId)) {
		return res.status(400).json({ error: 'You cannot block your own account' });
	}

	try {
		const user = await User.findById(id);
		if (!user) {
			return res.status(404).json({ error: 'User not found' });
		}

		if (user.isBlocked === isBlocked) {
			return res.json({ message: `User is already ${isBlocked ? 'blocked' : 'unblocked'}`, user: { id: user._id, isBlocked: user.isBlocked } });
		}

		user.isBlocked = isBlocked;
		await user.save();

		await AuditLog.create({
			actorId: req.userId,
			targetUserId: user._id,
			action: isBlocked ? 'user_blocked' : 'user_unblocked',
			details: isBlocked ? 'Blocked user' : 'Unblocked user'
		});

		return res.json({ message: isBlocked ? 'User blocked' : 'User unblocked', user: { id: user._id, isBlocked: user.isBlocked } });
	} catch (error) {
		return res.status(500).json({ error: 'Failed to update user block status' });
	}
});

// Delete a user, their notes, and record the administrative action.
app.delete('/admin/users/:id', auth, requireAdmin, async (req, res) => {
	const { id } = req.params;
	if (!mongoose.Types.ObjectId.isValid(id)) {
		return res.status(400).json({ error: 'Invalid user ID' });
	}
	if (id === String(req.userId)) {
		return res.status(400).json({ error: 'You cannot delete your own account' });
	}

	try {
		const user = await User.findById(id);
		if (!user) {
			return res.status(404).json({ error: 'User not found' });
		}

		if (user.role === 'admin' && await User.countDocuments({ role: 'admin' }) <= 1) {
			return res.status(400).json({ error: 'Cannot delete the last admin account' });
		}

		await AuditLog.create({
			actorId: req.userId,
			targetUserId: user._id,
			action: 'user_deleted',
			details: `Deleted user ${user.username}`
		});
		await Notes.deleteMany({ userId: user._id });
		await User.deleteOne({ _id: user._id });

		return res.json({ message: 'User deleted', user: { id: user._id } });
	} catch (error) {
		return res.status(500).json({ error: 'Failed to delete user' });
	}
});

// Search administrative audit logs.
app.get('/admin/audit-logs', auth, requireAdmin, async (req, res) => {
	const { userId, action, from, to } = req.query;
	if (userId !== undefined && (typeof userId !== 'string' || !mongoose.Types.ObjectId.isValid(userId))) {
		return res.status(400).json({ error: 'Invalid user ID' });
	}
	const isValidDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`)) && new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value;
	if ((from !== undefined && !isValidDate(from)) || (to !== undefined && !isValidDate(to))) {
		return res.status(400).json({ error: 'Dates must be valid YYYY-MM-DD values' });
	}
	if (from !== undefined && to !== undefined && from > to) {
		return res.status(400).json({ error: 'from must not be after to' });
	}
	if (action !== undefined && (typeof action !== 'string' || !action.trim())) {
		return res.status(400).json({ error: 'Action must be a non-empty string' });
	}
	if (action !== undefined && !AuditLog.schema.path('action').enumValues.includes(action)) {
		return res.status(400).json({ error: 'Invalid action' });
	}

	const filter = {};
	if (userId !== undefined) {
		const id = new mongoose.Types.ObjectId(userId);
		filter.$or = [{ actorId: id }, { targetUserId: id }];
	}
	if (action !== undefined) filter.action = action;
	if (from !== undefined || to !== undefined) {
		filter.createdAt = {};
		if (from !== undefined) filter.createdAt.$gte = new Date(`${from}T00:00:00.000Z`);
		if (to !== undefined) filter.createdAt.$lt = new Date(Date.parse(`${to}T00:00:00.000Z`) + 86400000);
	}

	try {
		const logs = await AuditLog.find(filter)
			.populate('actorId', 'username')
			.populate('targetUserId', 'username')
			.sort({ createdAt: -1 })
			.limit(100);
		return res.json(logs);
	} catch (error) {
		return res.status(500).json({ error: 'Failed to fetch audit logs' });
	}
});

// Authenticate a user and return a JSON Web Token.
app.post('/auth/login', async (req, res) => {
	const { email, password } = req.body;
	if (!email || !password) {
		return res.status(400).json({ error: 'Email and password are required' });
	}

	try {
		const user = await User.findOne({ email });
		if (!user || !(await bcrypt.compare(password, user.password))) {
			return res.status(401).json({ error: 'Invalid email or password' });
		}

		if (user.isBlocked) {
			return res.status(403).json({ error: 'Account is blocked' });
		}

		const token = jwt.sign(
			{ id: user._id, role: user.role },
			process.env.JWT_SECRET,
			{ expiresIn: '3h' }
		);
		const safeUser = user.toObject();
		delete safeUser.password;
		return res.status(200).json({ token, user: safeUser });
	} catch (error) {
		return res.status(500).json({ error: 'Failed to log in' });
	}
});

// Create a new note for the authenticated user.
app.post('/notes', auth, async (req, res) => {
	const { heading, content } = req.body;
	if (!heading) {
		return res.status(400).json({ error: 'Heading is required' });
	}

	try {
		const note = new Notes({ heading, content, userId: req.userId });
		await note.save();
		return res.status(201).json(note);
	} catch (error) {
		return res.status(500).json({ error: 'Failed to save note' });
	}
});

// Get all active notes belonging to the authenticated user.
app.get('/notes', auth, async (req, res) => {
	try {
		const notes = await Notes.find({ userId: req.userId, archived: false })
			.select('heading updatedAt')
			.sort({ updatedAt: -1 });
		return res.json(notes);
	} catch (error) {
		return res.status(500).json({ error: 'Failed to fetch notes' });
	}
});

// Get all archived notes belonging to the authenticated user.
app.get('/notes/archived', auth, async (req, res) => {
  try {
    const notes = await Notes.find({
      userId: req.userId,
      archived: true
    })
      .select('heading timeArchived')
      .sort({ timeArchived: -1 });

    return res.json(notes);
  } catch (error) {
    return res.status(500).json({ error: 'Failed to fetch archived notes' });
  }
});

// Get a specific active or archived note owned by the authenticated user.
app.get('/notes/:id', auth, async (req, res) => {
	const { id } = req.params;
	if (!mongoose.Types.ObjectId.isValid(id)) {
		return res.status(400).json({ error: 'Invalid note ID' });
	}

	try {
		const note = await Notes.findOne({ _id: id, userId: req.userId });
		if (!note) {
			return res.status(404).json({ error: 'Note not found' });
		}
		return res.json(note);
	} catch (error) {
		return res.status(500).json({ error: 'Failed to fetch note' });
	}
});

// Update the heading or content of an active note.
app.patch('/notes/:id', auth, async (req, res) => {
	const { id } = req.params;
	if (!mongoose.Types.ObjectId.isValid(id)) {
		return res.status(400).json({ error: 'Invalid note ID' });
	}

	const { heading, content } = req.body;
	if (heading === undefined && content === undefined) {
		return res.status(400).json({ error: 'Heading or content is required' });
	}

	try {
		const note = await Notes.findOne({ _id: id, userId: req.userId, archived: false });
		if (!note) {
			return res.status(404).json({ error: 'Note not found' });
		}

		if (heading !== undefined && (typeof heading !== 'string' || !heading.trim())) {
			return res.status(400).json({ error: 'Heading cannot be empty' });
		}
		if (heading !== undefined) {
			note.heading = heading;
        }
		if (content !== undefined) {
			note.content = content;
		}

		await note.save();
		return res.json(note);
	} catch (error) {
		return res.status(500).json({ error: 'Failed to update note' });
	}
});

// Move an active note to the archive.
app.patch('/notes/:id/archive', auth, async (req, res) => {
  const { id } = req.params;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ error: 'Invalid note ID' });
  }

  try {
    const note = await Notes.findOne({
      _id: id,
      userId: req.userId,
      archived: false
    });

    if (!note) {
      return res.status(404).json({ error: 'Note not found' });
    }

    note.archived = true;
    note.timeArchived = new Date();

    await note.save();
    return res.json(note);
  } catch (error) {
    return res.status(500).json({ error: 'Failed to archive note' });
  }
});

// Restore an archived note back to active notes.
app.patch('/notes/:id/restore', auth, async (req, res) => {
  const { id } = req.params;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ error: 'Invalid note ID' });
  }

  try {
    const note = await Notes.findOne({
      _id: id,
      userId: req.userId,
      archived: true
    });

    if (!note) {
      return res.status(404).json({ error: 'Archived note not found' });
    }

    note.archived = false;
    note.timeArchived = null;

    await note.save();
    return res.json(note);
  } catch (error) {
    return res.status(500).json({ error: 'Failed to restore note' });
  }
});


mongoose.connect(process.env.MONGODB_URI)
	.then(() => {
		app.listen(port, () => {
			console.log(`Server listening on port ${port}`);
		});
	})
	.catch((error) => {
		console.error('Failed to connect to MongoDB:', error);
		process.exit(1);
	});
