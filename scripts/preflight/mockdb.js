const Module = require('module');
const orig = Module._load;
const prismaStub = new Proxy({}, { get: () => new Proxy({}, { get: () => async () => null }) });
Module._load = function (req, ...rest) {
  if (req === '@mhc/database') {
    return { prisma: prismaStub, canActForArtist: async (u, id) => !!u && (u.role === 'ADMIN' || (u.userId === 'owner' && id === 'ism')) };
  }
  return orig.call(this, req, ...rest);
};
