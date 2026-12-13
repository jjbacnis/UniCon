/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Fails database-free tests before accidental real sockets or Mongoose connections.
 */

const net = require('node:net');
const tls = require('node:tls');
const mongoose = require('mongoose');

function denied() {
  throw new Error('Real connections are disabled in database-free tests');
}

net.Socket.prototype.connect = denied;
tls.connect = denied;
mongoose.Mongoose.prototype.connect = denied;
mongoose.Mongoose.prototype.createConnection = denied;
mongoose.connect = denied;
mongoose.createConnection = denied;
