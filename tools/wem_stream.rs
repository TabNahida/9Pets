// Adapter for the GPL-2.0-or-later audscan-core Vorbis converter.
// Build locally via tools/prepare_wem.py. Input and output are framed bytes.
// No audio paths or filesystem operations are passed to the decoder.
#![allow(dead_code)]
use std::io::{self, Read, Write};
#[path="../.deps/bundle-audio/audscan/src/convert/bits.rs"] mod bits;
#[path="../.deps/bundle-audio/audscan/src/convert/wem.rs"] mod wem;
#[path="../.deps/bundle-audio/audscan/src/convert/ogg_out.rs"] mod ogg_out;
#[path="../.deps/bundle-audio/audscan/src/convert/vorbis.rs"] mod vorbis;

#[derive(Debug)]
enum ConvertError {
    NotWem(String), Invalid(String), Unsupported(String),
    Partial { have: usize, declared: usize },
}

// Only the Ogg serial number uses this hash. It need not be a checksum.
mod crc32fast {
    pub fn hash(bytes: &[u8]) -> u32 {
        bytes.iter().take(1024).fold(bytes.len() as u32, |n,&b| n.wrapping_mul(16777619) ^ b as u32)
    }
}

mod formats {
    pub mod ogg {
        const fn polynomial(mut value: u32) -> u32 {
            let mut n = 8;
            while n > 0 {
                value = (value << 1) ^ if value >> 31 == 1 {0x04c11db7} else {0};
                n -= 1;
            }
            value
        }
        const TABLE: [u32;256] = {
            let mut table = [0;256];
            let mut i = 0;
            while i < 256 {
                table[i] = polynomial((i as u32) << 24);
                i += 1;
            }
            table
        };
        pub fn crc(data: &[u8]) -> u32 {
            data.iter().fold(0u32, |n,&b| (n << 8) ^ TABLE[((n >> 24) as u8 ^ b) as usize])
        }
    }
}

fn main() -> io::Result<()> {
    let mut input = io::stdin().lock();
    let mut output = io::stdout().lock();
    let mut size = [0; 4];
    while input.read_exact(&mut size).is_ok() {
        let len = u32::from_le_bytes(size) as usize;
        if len == 0 || len > 256 << 20 { break; }
        let mut raw = vec![0u8;len];
        input.read_exact(&mut raw)?;
        let result = std::panic::catch_unwind(|| wem::Wem::parse(&raw).and_then(|w| vorbis::to_ogg(&w)));
        let bytes = match result {
            Ok(Ok(data)) => data,
            Ok(Err(msg)) => format!("{msg:?}").into_bytes(),
            Err(_) => b"invalid packet".to_vec(),
        };
        output.write_all(&(bytes.len() as u32).to_le_bytes())?;
        output.write_all(&bytes)?;
        output.flush()?;
    }
    Ok(())
}
