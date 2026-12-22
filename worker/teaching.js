import { NECESSITY_VALUES, REGULARITY_VALUES, cleanLabel, pickTag } from './schema.js';

export async function handleTeaching({ env, body, userId, reply }) {

  if (body.action === 'add_imported_db') {
    const dbId = crypto.randomUUID();
    // projectName is optional: empty means the records appear as ordinary income and expenses.
    await env.DB.prepare("INSERT INTO Imported_Databases (ID, User_ID, Project_Name, API_URL, Default_Regularity, Default_Necessity, Default_Exclude, Default_Main_Group, Default_Sub_Group) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(dbId, body.userId || body.id, cleanLabel(body.projectName), body.apiUrl, pickTag(body.defaultRegularity, REGULARITY_VALUES), pickTag(body.defaultNecessity, NECESSITY_VALUES), body.defaultExclude ? 1 : 0, cleanLabel(body.defaultMainGroup), cleanLabel(body.defaultSubGroup)).run();
    return reply({ status: "success", dbId });
  }

  if (body.action === 'update_imported_db_defaults') {
    // projectName is optional here too: when sent, it renames the project (empty = ordinary income and expenses)
    const setProject = Object.prototype.hasOwnProperty.call(body, 'projectName');
    await env.DB.prepare("UPDATE Imported_Databases SET Default_Regularity = ?, Default_Necessity = ?, Default_Exclude = ?, Default_Main_Group = ?, Default_Sub_Group = ?" + (setProject ? ", Project_Name = ?" : "") + " WHERE ID = ? AND User_ID = ?")
      .bind(pickTag(body.defaultRegularity, REGULARITY_VALUES), pickTag(body.defaultNecessity, NECESSITY_VALUES), body.defaultExclude ? 1 : 0, cleanLabel(body.defaultMainGroup), cleanLabel(body.defaultSubGroup), ...(setProject ? [cleanLabel(body.projectName)] : []), body.dbId, body.userId).run();
    return reply({ status: "success" });
  }

  if (body.action === 'remove_imported_db') {
    await env.DB.prepare("DELETE FROM Imported_Databases WHERE ID = ? AND User_ID = ?")
      .bind(body.dbId, body.userId).run();
    return reply({ status: "success" });
  }

  if (body.action === 'get_imported_dbs') {
    let databases = [];
    try {
      const { results } = await env.DB.prepare("SELECT * FROM Imported_Databases WHERE User_ID = ? ORDER BY Project_Name ASC").bind(body.userId).all();
      databases = results;
    } catch(e) { }
    return reply({ status: "success", databases });
  }

  if (body.action === 'add_hours_batch') {
    const stmt = env.DB.prepare(`
      INSERT INTO Teaching_Hours 
      (Entry_ID, User_ID, Date, Start_Time, End_Time, Total_Hours, University, College, Subject_Code, Payment_Status, Date_Paid, Total_Earnings) 
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Unpaid', NULL, ?)
    `);

    const batchList = body.records.map(record => {
      const totalEarnings = parseFloat(record.Total_Hours || 0) * parseFloat(record.Rate || 0);
      const entryId = crypto.randomUUID();
      return stmt.bind(
        entryId, userId, record.Date, record.Start_Time || '', record.End_Time || '', record.Total_Hours, 
        record.University, record.College, record.Subject_Code, totalEarnings
      );
    });

    await env.DB.batch(batchList);
    return reply({ status: "success", count: batchList.length });
  }

  if (body.action === 'edit_hours_batch') {
    const updateStmt = env.DB.prepare(`
      UPDATE Teaching_Hours 
      SET Date = ?, Start_Time = ?, End_Time = ?, Total_Hours = ?, University = ?, College = ?, Subject_Code = ?, Total_Earnings = ?
      WHERE Entry_ID = ? AND User_ID = ?
    `);

    const batchList = body.records.map(record => {
       return updateStmt.bind(
         record.Date, record.Start_Time || '', record.End_Time || '', record.Total_Hours, 
         record.University, record.College, record.Subject_Code, record.Total_Earnings,
         record.Entry_ID, userId
       );
    });

    await env.DB.batch(batchList);
    return reply({ status: "success", count: batchList.length });
  }

  if (body.action === 'delete_hours_batch') {
    const placeholders = body.entryIds.map(() => '?').join(',');
    const query = `DELETE FROM Teaching_Hours WHERE User_ID = ? AND Entry_ID IN (${placeholders})`;
    await env.DB.prepare(query).bind(userId, ...body.entryIds).run();
    
    return reply({ status: "success" });
  }

  if (body.action === 'update_payment') {
    const placeholders = body.entryIds.map(() => '?').join(',');
    const query = `UPDATE Teaching_Hours SET Payment_Status = 'Paid', Date_Paid = ? WHERE User_ID = ? AND Entry_ID IN (${placeholders})`;
    
    await env.DB.prepare(query).bind(body.datePaid, userId, ...body.entryIds).run();
    
    return reply({ status: "success" });
  }

  if (body.action === 'add_resource') {
    let finalUrl = body.url;

    if (body.resourceType && body.resourceType !== 'link') {
      if (!env.GAS_WEBHOOK_URL) {
        return reply({ status: "error", message: "GAS_WEBHOOK_URL missing in environment." });
      }
      
      const driveRes = await fetch(env.GAS_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: body.resourceType, title: body.title, url: body.url }),
        redirect: 'follow'
      });
      
      const driveText = await driveRes.text();
      let driveData;
      try {
          driveData = JSON.parse(driveText);
      } catch (err) {
          return reply({ status: "error", message: "Google Drive automation failed: " + driveText.substring(0, 150) });
      }
      
      if (driveData.error) {
         return reply({ status: "error", message: driveData.error });
      }
      finalUrl = driveData.url;
    }

    const resourceId = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO Resource_Links (Resource_ID, User_ID, Category, Title, URL, Is_Deleted) VALUES (?, ?, ?, ?, ?, 0)")
      .bind(resourceId, userId, body.category, body.title, finalUrl).run();
    return reply({ status: "success", resourceId });
  }

  if (body.action === 'edit_resource') {
    await env.DB.prepare("UPDATE Resource_Links SET Category = ?, Title = ?, URL = ? WHERE Resource_ID = ? AND User_ID = ?")
      .bind(body.category, body.title, body.url, body.resourceId, userId).run();
    return reply({ status: "success" });
  }

  if (body.action === 'archive_resource') {
    // Hide (or bring back) a link without deleting it
    await env.DB.prepare("UPDATE Resource_Links SET Is_Archived = ? WHERE Resource_ID = ? AND User_ID = ?")
      .bind(body.archived ? 1 : 0, body.resourceId, userId).run();
    return reply({ status: "success" });
  }

  if (body.action === 'delete_resource') {
    await env.DB.prepare("UPDATE Resource_Links SET Is_Deleted = 1 WHERE Resource_ID = ? AND User_ID = ?")
      .bind(body.resourceId, userId).run();
    return reply({ status: "success" });
  }

  return null;
}
