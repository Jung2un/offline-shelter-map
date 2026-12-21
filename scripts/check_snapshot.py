"""Compute a deterministic hash independent of ZIP timestamps and compression."""
from pathlib import Path
import hashlib,sys
folder = Path(sys.argv[1])
digest = hashlib.sha256()
paths = sorted((folder/'tiles').rglob('*.json'))
if not paths:
    raise SystemExit('Empty tile snapshot')
for path in paths:
    digest.update(path.relative_to(folder).as_posix().encode()+b'\0')
    digest.update(hashlib.sha256(path.read_bytes()).digest())
print(digest.hexdigest())
if len(sys.argv)>2 and digest.hexdigest()!=sys.argv[2]:
    raise SystemExit('Tile content mismatch')
