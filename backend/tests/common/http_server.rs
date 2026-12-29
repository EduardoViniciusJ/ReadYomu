//! A web server on this computer, in the place of the internet.

use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Read, Write},
    net::{TcpListener, TcpStream},
    sync::{Arc, Mutex},
    thread,
    time::Duration,
};

/// How the body of an answer arrives.
#[derive(Clone, Copy)]
pub enum Delivery {
    Whole,
    /// Without saying the size: it ends when the connection closes.
    Unsized,
    /// Promises everything, sends this many bytes and hangs up.
    Cut(usize),
    /// Sends this many bytes and then stays silent until the client leaves.
    Silent(usize),
    /// The same, without saying the size.
    Endless(usize),
    /// Nothing, not even the status, before this long.
    Late(Duration),
    /// In this many pieces, each after this long.
    Slow(u32, Duration),
}

#[derive(Clone)]
pub struct Reply {
    pub status: u16,
    pub headers: Vec<(&'static str, String)>,
    pub body: Vec<u8>,
    pub delivery: Delivery,
}

impl Reply {
    pub fn new(status: u16, body: impl Into<Vec<u8>>) -> Self {
        Self {
            status,
            headers: Vec::new(),
            body: body.into(),
            delivery: Delivery::Whole,
        }
    }

    pub fn ok(body: impl Into<Vec<u8>>) -> Self {
        Self::new(200, body)
    }

    pub fn delivered(self, delivery: Delivery) -> Self {
        Self { delivery, ..self }
    }

    pub fn header(mut self, name: &'static str, value: impl Into<String>) -> Self {
        self.headers.push((name, value.into()));
        self
    }
}

/// A request that arrived.
#[derive(Debug, Clone)]
pub struct Received {
    pub method: String,
    /// Without the query.
    pub path: String,
    pub query: String,
    /// The names are in lowercase.
    pub headers: HashMap<String, String>,
    pub body: String,
}

#[derive(Default)]
struct Shared {
    replies: Mutex<HashMap<String, Reply>>,
    received: Mutex<Vec<Received>>,
}

pub struct HttpServer {
    address: String,
    shared: Arc<Shared>,
}

impl HttpServer {
    pub fn start() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").expect("a free port");
        let address = format!("http://{}", listener.local_addr().unwrap());
        let shared = Arc::new(Shared::default());
        let server = shared.clone();
        // It ends with the test program.
        thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let shared = server.clone();
                thread::spawn(move || answer(stream, &shared));
            }
        });
        Self { address, shared }
    }

    pub fn url(&self, path: &str) -> String {
        format!("{}{path}", self.address)
    }

    /// From now on, `path` answers this. Any other path is a 404.
    pub fn serve(&self, path: &str, reply: Reply) {
        let mut replies = self.shared.replies.lock().unwrap();
        replies.insert(path.to_owned(), reply);
    }

    pub fn received(&self) -> Vec<Received> {
        self.shared.received.lock().unwrap().clone()
    }

    /// The paths asked for, in order.
    pub fn paths(&self) -> Vec<String> {
        self.received().into_iter().map(|one| one.path).collect()
    }
}

/// One request per connection. A client that leaves early is not a problem.
fn answer(mut stream: TcpStream, shared: &Shared) {
    let Some(request) = read_request(&stream) else {
        return;
    };
    let reply = shared.replies.lock().unwrap().get(&request.path).cloned();
    shared.received.lock().unwrap().push(request);
    let _ = send(&mut stream, reply.unwrap_or_else(|| Reply::new(404, "")));
}

fn read_request(stream: &TcpStream) -> Option<Received> {
    let mut reader = BufReader::new(stream);
    let mut line = String::new();
    reader.read_line(&mut line).ok()?;
    let mut parts = line.split_whitespace();
    let method = parts.next()?.to_owned();
    let (path, query) = parts
        .next()
        .map(|url| url.split_once('?').unwrap_or((url, "")))?;
    let headers = read_headers(&mut reader)?;
    let length = headers.get("content-length");
    let mut body = vec![0; length.map_or(0, |length| length.parse().unwrap())];
    reader.read_exact(&mut body).ok()?;
    Some(Received {
        method,
        path: path.to_owned(),
        query: query.to_owned(),
        headers,
        body: String::from_utf8(body).ok()?,
    })
}

fn read_headers(reader: &mut impl BufRead) -> Option<HashMap<String, String>> {
    let mut headers = HashMap::new();
    loop {
        let mut line = String::new();
        reader.read_line(&mut line).ok()?;
        let Some((name, value)) = line.trim_end().split_once(':') else {
            return Some(headers);
        };
        headers.insert(name.to_ascii_lowercase(), value.trim().to_owned());
    }
}

fn send(stream: &mut TcpStream, reply: Reply) -> std::io::Result<()> {
    if let Delivery::Late(wait) = reply.delivery {
        thread::sleep(wait);
    }
    let mut head = format!("HTTP/1.1 {} Status\r\nconnection: close\r\n", reply.status);
    if !matches!(reply.delivery, Delivery::Unsized | Delivery::Endless(_)) {
        head += &format!("content-length: {}\r\n", reply.body.len());
    }
    for (name, value) in &reply.headers {
        head += &format!("{name}: {value}\r\n");
    }
    stream.write_all(format!("{head}\r\n").as_bytes())?;
    if let Delivery::Slow(pieces, wait) = reply.delivery {
        for piece in reply
            .body
            .chunks(reply.body.len().div_ceil(pieces as usize))
        {
            thread::sleep(wait);
            stream.write_all(piece)?;
        }
        return stream.flush();
    }
    let sent = match reply.delivery {
        Delivery::Whole | Delivery::Unsized | Delivery::Late(_) | Delivery::Slow(..) => {
            reply.body.len()
        }
        Delivery::Cut(bytes) | Delivery::Silent(bytes) | Delivery::Endless(bytes) => bytes,
    };
    stream.write_all(&reply.body[..sent])?;
    stream.flush()?;
    if matches!(reply.delivery, Delivery::Silent(_) | Delivery::Endless(_)) {
        // Returns when the client hangs up; the limit is only a safety net.
        stream.set_read_timeout(Some(Duration::from_secs(60)))?;
        let _ = stream.read(&mut [0]);
    }
    Ok(())
}
