let ioServer = null;

export function attachRealtime(server) {
  ioServer = server;
}

export function publishPublicEvent(event) {
  if (event && ioServer) ioServer.emit('feed:event', event);
}

export function publishAccountRefresh(userId) {
  if (userId && ioServer) ioServer.to(`user:${userId}`).emit('account:refresh');
}

export function publishUserActivity(event, userId) {
  publishPublicEvent(event);
  publishAccountRefresh(userId);
}
