// Idempotent MongoDB Single-Node Replica Set initialization script.
// Executed by the `mongo-init` service against `mongo:27017`.

const rsName = process.env.MONGO_REPLICA_SET || 'rs0';
const memberHost = process.env.MONGO_REPLICA_HOST || '127.0.0.1:27017';

function isReplicaSetInitialized() {
  try {
    const status = rs.status();
    if (status.ok === 1) {
      print(`Replica set "${status.set}" is already initialized (myState=${status.myState}).`);
      return true;
    }
    return false;
  } catch (err) {
    if (err && (err.codeName === 'NotYetInitialized' || err.code === 94)) {
      return false;
    }
    print(`Unexpected error checking rs.status(): ${err}`);
    quit(1);
  }
}

if (!isReplicaSetInitialized()) {
  print(`Initializing MongoDB replica set "${rsName}" with member "${memberHost}"...`);
  const initResult = rs.initiate({
    _id: rsName,
    members: [{ _id: 0, host: memberHost }],
  });

  if (!initResult || initResult.ok !== 1) {
    print(`Failed to initiate replica set: ${JSON.stringify(initResult)}`);
    quit(1);
  }
  print(`Replica set "${rsName}" initiation accepted.`);
}

// Wait until this node is elected as a writable PRIMARY before exiting 0.
const maxAttempts = 30;
for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
  try {
    const hello = db.adminCommand({ hello: 1 });
    const status = rs.status();

    if (
      status.ok === 1 &&
      status.myState === 1 &&
      hello.isWritablePrimary === true &&
      hello.setName === rsName
    ) {
      print(`MongoDB replica set "${rsName}" is healthy and PRIMARY is writable.`);
      quit(0);
    }
  } catch (_err) {
    // Election may still be in progress; retry until timeout.
  }

  sleep(1000);
}

print('Timed out waiting for MongoDB replica set PRIMARY election.');
try {
  printjson(rs.status());
} catch (_err) {
  // Ignore secondary diagnostic error.
}
quit(1);
