import mongoose from 'mongoose';
import { Activity, Team, User, Workout } from '../models/index.js';

function httpError(status: number, message: string) {
  return Object.assign(new Error(message), { status });
}

export async function listActivities() {
  return Activity.find().lean();
}

export async function createActivity(input: unknown) {
  if (!input || typeof input !== 'object') throw httpError(400, 'Valid activity data is required');
  const { userId, teamId, type, minutes } = input as Record<string, unknown>;
  if (typeof userId !== 'string' || !mongoose.isValidObjectId(userId) ||
      typeof teamId !== 'string' || !mongoose.isValidObjectId(teamId)) {
    throw httpError(400, 'Valid userId and teamId are required');
  }
  if (typeof type !== 'string' || !type.trim()) throw httpError(400, 'Activity type is required');
  if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes < 1) {
    throw httpError(400, 'Minutes must be a positive number');
  }
  const [user, team] = await Promise.all([
    User.findById(userId),
    Team.findById(teamId),
  ]);
  if (!user || !team) throw httpError(404, 'User or team was not found');
  return Activity.create({
    user: user._id,
    team: team._id,
    type: type.trim(),
    minutes,
    points: minutes,
    occurredAt: new Date(),
  });
}

export async function listTeams() {
  return Team.find().lean();
}

export async function createTeam(input: unknown) {
  if (!input || typeof input !== 'object') throw httpError(400, 'Valid team data is required');
  const { name, mascot, members } = input as Record<string, unknown>;
  if (typeof name !== 'string' || !name.trim()) throw httpError(400, 'Team name is required');
  if (typeof mascot !== 'string' || !mascot.trim()) throw httpError(400, 'Team mascot is required');
  if (members !== undefined && !Array.isArray(members)) throw httpError(400, 'Team members must be an array');
  const memberIds = Array.isArray(members)
    ? members.map((member) => {
        if (typeof member !== 'string' || !mongoose.isValidObjectId(member)) {
          throw httpError(400, 'Every team member must have a valid ID');
        }
        return member;
      })
    : [];
  return Team.create({ name: name.trim(), mascot: mascot.trim(), members: memberIds });
}

export async function getLeaderboard() {
  const totals = await Activity.aggregate<{ _id: mongoose.Types.ObjectId; totalPoints: number }>([
    { $group: { _id: '$team', totalPoints: { $sum: '$points' } } },
    { $sort: { totalPoints: -1 } },
  ]);
  const teams = await Team.find({ _id: { $in: totals.map((entry) => entry._id) } }).lean();
  const names = new Map(teams.map((team) => [team._id.toString(), team.name]));
  return totals
    .filter((entry) => names.has(entry._id.toString()))
    .map((entry, index) => ({
      teamName: names.get(entry._id.toString()) as string,
      totalPoints: entry.totalPoints,
      rank: index + 1,
    }));
}

export async function suggestWorkouts(userEmail: string) {
  const user = await User.findOne({ email: userEmail.trim().toLowerCase() });
  if (!user) throw httpError(404, 'User was not found');
  const recent = await Activity.findOne({ user: user._id }).sort({ occurredAt: -1 }).lean();
  const activityFocus: Record<string, string> = {
    run: 'endurance',
    walk: 'mobility',
    cycle: 'endurance',
    strength: 'strength',
  };
  const candidates = [user.fitnessGoal, recent ? activityFocus[recent.type.toLowerCase()] : undefined]
    .filter((focus): focus is string => Boolean(focus));
  const workouts = await Workout.find({ focus: { $in: candidates } }).lean();
  const byFocus = new Map(workouts.map((workout) => [workout.focus.toLowerCase(), workout]));
  const ordered = candidates
    .map((focus) => byFocus.get(focus.toLowerCase()))
    .filter((workout) => Boolean(workout));
  return ordered.map((workout) => ({
    ...workout,
    reason: recent
      ? `Matches your ${recent.type} activity and ${user.fitnessGoal} goal`
      : `Matches your ${user.fitnessGoal} goal`,
  }));
}

export { User };
