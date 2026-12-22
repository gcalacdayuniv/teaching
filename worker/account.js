export async function handleAccount({ env, body, userId, reply }) {
  if (body.action === 'login') {
    const loginStr = String(body.username).toLowerCase();
    const rawInput = String(body.username);

    const { results } = await env.DB.prepare(`
      SELECT User_ID as id, Username as username, Name as name, Avatar as avatar, Email as email, Contact_Number as contact 
      FROM Users 
      WHERE (LOWER(Username) = ? OR LOWER(Email) = ? OR Contact_Number = ?) AND Password = ?
    `)
      .bind(loginStr, loginStr, rawInput, body.password)
      .all();
      
    if (results.length > 0) {
      return reply({ status: "success", user: results[0] });
    }
    return reply({ status: "error", message: "Invalid credentials" });
  }

  if (body.action === 'update_details') {
    await env.DB.prepare("UPDATE Users SET Name = ?, Username = ?, Email = ?, Contact_Number = ? WHERE User_ID = ?")
      .bind(body.name, body.username, body.email, body.contact, body.id).run();
      
    return reply({ status: "success" });
  }

  if (body.action === 'update_avatar') {
    const full = typeof body.avatarFull === 'string' && body.avatarFull.startsWith('data:image/') && body.avatarFull.length <= 900000 ? body.avatarFull : null;
    const result = await env.DB.prepare("UPDATE Users SET Avatar = ?, Avatar_Full = ? WHERE User_ID = ? AND Password = ?")
      .bind(body.avatar, full, body.id, body.password).run();
      
    if (result.meta.changes > 0) {
      return reply({ status: "success", newAvatar: body.avatar });
    } else {
      return reply({ status: "error", message: "Incorrect password" });
    }
  }

  // The sharp copy of the signed-in person's own photo (empty if they uploaded before this existed)
  if (body.action === 'get_avatar_full') {
    const row = await env.DB.prepare("SELECT Avatar_Full as full FROM Users WHERE User_ID = ?").bind(userId).first();
    return reply({ status: "success", avatar: (row && row.full) || null });
  }

  if (body.action === 'update_password') {
    const result = await env.DB.prepare("UPDATE Users SET Password = ? WHERE User_ID = ? AND Password = ?")
      .bind(body.newPassword, body.id, body.currentPassword).run();
      
    if (result.meta.changes > 0) {
      return reply({ status: "success" });
    } else {
      return reply({ status: "error", message: "Incorrect current password" });
    }
  }

  return null;
}
