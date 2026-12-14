fn main() {
    println!("cargo:rerun-if-env-changed=CSGL_MODE");
    tauri_build::build()
}
