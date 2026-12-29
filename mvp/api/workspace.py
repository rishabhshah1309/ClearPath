from clearpath.service import create_app
from clearpath.storage import BlobStore

app = create_app(BlobStore())
