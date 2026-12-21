//! The listening end of the channel on each system. Only this computer can
//! connect; the token in `session` decides who gets answers.

#[cfg(windows)]
pub use self::pipe::Listener;
#[cfg(unix)]
pub use self::socket::Listener;

#[cfg(windows)]
mod pipe {
    use std::{io, mem};

    use tokio::net::windows::named_pipe::{NamedPipeServer, ServerOptions};

    pub type Stream = NamedPipeServer;

    /// A pipe instance always waits for the next client.
    pub struct Listener {
        name: String,
        next: NamedPipeServer,
    }

    impl Listener {
        /// Fails if a pipe of this name exists: no other program can hold it first.
        pub fn bind(name: &str) -> io::Result<Self> {
            let next = options().first_pipe_instance(true).create(name)?;
            Ok(Self {
                name: name.to_owned(),
                next,
            })
        }

        pub async fn accept(&mut self) -> io::Result<Stream> {
            let connected = self.next.connect().await;
            // A failed instance is replaced too, so the loop can go on.
            let next = options().create(&self.name)?;
            let current = mem::replace(&mut self.next, next);
            connected.map(|()| current)
        }
    }

    /// Clients that come through the network are refused by the system.
    fn options() -> ServerOptions {
        let mut options = ServerOptions::new();
        options.reject_remote_clients(true);
        options
    }
}

#[cfg(unix)]
mod socket {
    use std::{
        fs::{self, Permissions},
        io,
        os::unix::fs::PermissionsExt,
    };

    use tokio::net::{UnixListener, UnixStream};

    pub type Stream = UnixStream;

    pub struct Listener(UnixListener);

    impl Listener {
        /// A socket left by a closed app is removed first: only one app runs at a
        /// time. The folder is already only the user's; the socket is too.
        pub fn bind(path: &str) -> io::Result<Self> {
            let _ = fs::remove_file(path);
            let listener = UnixListener::bind(path)?;
            fs::set_permissions(path, Permissions::from_mode(0o600))?;
            Ok(Self(listener))
        }

        pub async fn accept(&mut self) -> io::Result<Stream> {
            Ok(self.0.accept().await?.0)
        }
    }
}
